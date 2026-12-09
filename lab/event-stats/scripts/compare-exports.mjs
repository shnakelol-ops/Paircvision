#!/usr/bin/env node
// Export consistency: the Match Analysis PNGs (Dashboard, Scoring Map, Turnover Map) as the app
// drew them (run-export-png-probe.mjs capture) against the independent expected ledgers.
// (Guardian V1, C4.) Reads ONLY the capture, the fixture, the ledger and rules/sport-rules.json —
// never app code or the app's view model.
//
//   node compare-exports.mjs <png-exports.json> <fixture.json> <ledger.json> <out.json>
//
// Checks, per PNG: team names, scoreline, margin, every figure against the ledger (HT = first half,
// FT = full match), the halves split, sport terminology (rules table + restart wording), the Scoring
// Map legend and its marker counts per category (locked marker set, CLAUDE.md), the Turnover Map
// markers, every text inside the image, no overlapping text, no empty text, and that viewing a saved
// match wrote nothing. Visual quality (legibility, crest rendering, colour) is NOT judged here: the
// PNGs are saved for human review.

import { readFileSync, writeFileSync } from "node:fs";

const [capPath, fxPath, ledgerPath, outPath] = process.argv.slice(2);
const cap = JSON.parse(readFileSync(capPath, "utf8"));
const fx = JSON.parse(readFileSync(fxPath, "utf8"));
const L = JSON.parse(readFileSync(ledgerPath, "utf8"));
const RULES = JSON.parse(readFileSync(new URL("../rules/sport-rules.json", import.meta.url), "utf8")).sports[fx.sport] ?? {};
const PUCK = fx.sport === "hurling" || fx.sport === "camogie";
const checks = [];
const ck = (png, check, expected, actual) => checks.push({ png, check, expected, actual, pass: JSON.stringify(expected) === JSON.stringify(actual) });

const pad2 = (n) => String(n).padStart(2, "0");
const scoreText = (s) => `${s.goals}-${pad2(s.points)}`;
const pct = (num, den) => (den ? `${Math.round((num / den) * 100)}%` : "—");
const name = { FOR: fx.homeTeam, OPP: fx.awayTeam };
const other = (t) => (t === "FOR" ? "OPP" : "FOR");
const after = (texts, label, n = 1, from = 0) => { const i = texts.indexOf(label, from); return i < 0 ? null : texts.slice(i + 1, i + 1 + n); };
const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : "0");

function marginText(scope, period) {
  const h = L[scope].FOR.score.total, a = L[scope].OPP.score.total, d = Math.abs(h - a);
  if (d === 0) return period === "HT" ? "Level" : "Draw";
  const lead = h > a ? fx.homeTeam : fx.awayTeam;
  return period === "HT" ? `${lead} lead by ${d}` : `${lead} won by ${d}`;
}

/** Layout: every text inside the image; no two texts overlapping; no empty text. */
function layout(e) {
  const own = e.texts.filter((t) => !t.nested);
  const box = (t) => {
    const x0 = t.align === "center" ? t.x - t.w / 2 : t.align === "right" || t.align === "end" ? t.x - t.w : t.x;
    const asc = t.asc || 0, desc = t.desc || 0;
    return { x0, x1: x0 + t.w, y0: t.y - asc, y1: t.y + desc, t: t.t };
  };
  const boxes = own.filter((t) => t.t.trim()).map(box);
  const outside = boxes.filter((b) => b.x0 < -0.5 || b.x1 > e.w + 0.5 || b.y0 < -0.5 || b.y1 > e.h + 0.5).map((b) => b.t);
  ck(e.name, "layout: every text lies inside the image", [], outside);
  const overl = [];
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i], b = boxes[j];
    const ox = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), oy = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
    if (ox > 2 && oy > 2) overl.push(`${a.t} ⟂ ${b.t}`);
  }
  ck(e.name, "layout: no two texts overlap", [], overl);
  ck(e.name, "layout: no empty text drawn", 0, own.filter((t) => !t.t.trim()).length);
  if (e.name.startsWith("pack-")) ck(e.name, "image is 1080 × 1920", [1080, 1920], [e.w, e.h]); // Intelligence Pack cards are portrait stories
  else if (e.page === "players") ck(e.name, "image is 1080 wide (outfield 1350 tall, goalkeeper 1920)", true, e.w === 1080);
  else if (!e.name.startsWith("summary")) ck(e.name, "image is 1080 × 1350", [1080, 1350], [e.w, e.h]); // the summary card's height follows its content
}

function wording(e, texts) {
  const joined = texts.join(" | ");
  const hits = [];
  for (const f of RULES.wording?.forbidden ?? []) {
    const re = new RegExp(f.pattern, f.flags ?? "i");
    for (const t of texts) if (re.test(t) && !Object.values(name).includes(t)) hits.push(`${f.id}: ${t}`);
  }
  if (PUCK && /kick-?outs?/i.test(joined)) hits.push("restart: kickout wording in a puck-out sport");
  if (!PUCK && /puck-?outs?/i.test(joined)) hits.push("restart: puck-out wording in football");
  ck(e.name, "terminology: sport wording (rules table + restart term)", [], hits);
}

function dashboard(e, texts, scope, period) {
  const F = L[scope].FOR, O = L[scope].OPP;
  ck(e.name, "stage label", period === "HT" ? "HALF-TIME" : "FULL-TIME", texts.find((t) => /^(HALF|FULL)-TIME$/.test(t)) ?? null);
  ck(e.name, "home team name, score and total", [fx.homeTeam, scoreText(F.score), `(${F.score.total})`], after(texts, fx.homeTeam, 2) ? [fx.homeTeam, ...after(texts, fx.homeTeam, 2)] : null);
  ck(e.name, "away team name, score and total", [fx.awayTeam, scoreText(O.score), `(${O.score.total})`], after(texts, fx.awayTeam, 2) ? [fx.awayTeam, ...after(texts, fx.awayTeam, 2)] : null);
  ck(e.name, "margin names the team", marginText(scope, period), texts.find((t) => / (lead|won) by \d+$|^Level$|^Draw$/.test(t)) ?? null);
  ck(e.name, "shooting accuracy (both teams)", [fx.homeTeam, fx.awayTeam, pct(F.conversion.num, F.conversion.den), pct(O.conversion.num, O.conversion.den),
    `${F.conversion.num} of ${F.conversion.den} shots scored`, `${O.conversion.num} of ${O.conversion.den} shots scored`], after(texts, "SHOOTING ACCURACY", 6));
  const restartTitle = PUCK ? "OWN PUCKOUTS RETAINED" : "OWN KICKOUTS RETAINED";
  const r = (T) => T.ownRestarts.retention;
  ck(e.name, `${restartTitle} (both teams)`, [fx.homeTeam, fx.awayTeam, pct(r(F).num, r(F).den), pct(r(O).num, r(O).den),
    `${r(F).num} of ${r(F).den} retained`, `${r(O).num} of ${r(O).den} retained`], after(texts, restartTitle, 6));
  ck(e.name, "turnovers won (both teams)", [fx.homeTeam, fx.awayTeam, String(F.turnoversWon), String(O.turnoversWon)], after(texts, "TURNOVERS WON", 4));
}

function legendLabels(e) {
  const labels = ["Goal", "Point", "Two-pointer", "Wide", "Dropped short", "Hit the post", "Blocked / saved"];
  return e.texts.filter((t) => !t.nested && t.x > 400 && labels.includes(t.t));
}

function scoring(e, texts, scope, period, team) {
  const T = L[scope][team], O = L[scope][other(team)];
  const T_score = `${scoreText(T.score)} (${T.score.total})`, O_score = `${scoreText(O.score)} (${O.score.total})`;
  ck(e.name, "title and team", ["SCORING MAP", name[team]], after(texts, "SCORING MAP", 1) ? ["SCORING MAP", ...after(texts, "SCORING MAP", 1)] : null);
  // Team-relative: the selected team's name is the heading line; its score, then the opponent's.
  ck(e.name, "scoreline (selected team first, then the named opponent)", `${T_score} v ${name[other(team)]} ${O_score}`, texts.find((t) => t.includes(" v ")) ?? null);
  ck(e.name, "shooting accuracy", [pct(T.conversion.num, T.conversion.den), `${T.conversion.num} of ${T.conversion.den} shots scored`], after(texts, "SHOOTING ACCURACY", 2));
  if (period === "FT") {
    const h1 = L.H1[team].conversion, h2 = L.H2[team].conversion;
    ck(e.name, "halves split", `1st half ${h1.num}/${h1.den} · 2nd half ${h2.num}/${h2.den}`, texts.find((t) => t.startsWith("1st half")) ?? null);
  }
  ck(e.name, "scoring shots", String(T.scoresCount), after(texts, "SCORING SHOTS", 1)?.[0] ?? null);
  ck(e.name, "goals", String(T.goals), after(texts, "Goals", 1)?.[0] ?? null);
  ck(e.name, "one-point scores", String(T.pointScores), after(texts, "One-point scores", 1)?.[0] ?? null);
  // Football always shows the two-point row; hurling never; camogie only once one is scored (OBS-5).
  const twoRowShown = fx.sport === "hurling" ? false : fx.sport === "camogie" ? T.twoPointScores > 0 : true;
  ck(e.name, "two-point scores row", twoRowShown ? String(T.twoPointScores) : null, after(texts, "Two-point scores", 1)?.[0] ?? null);
  const missed = T.attempts - T.scoresCount;
  ck(e.name, "missed", String(missed), after(texts, "MISSED", 1)?.[0] ?? null);
  ck(e.name, "misses by type (wide, short, post, blocked / saved)", [T.wides, T.shotShort, T.shotPost, T.shotBlockSave].map(String),
    ["Wide", "Dropped short", "Hit the post", "Blocked / saved"].map((l) => { const i = texts.findIndex((t, k) => t === l && k > texts.indexOf("MISSED")); return i < 0 ? null : texts[i + 1]; }));
  const src = (s) => `${s.scores} ${s.scores === 1 ? "score" : "scores"} · ${scoreText({ goals: s.goals, points: s.value - s.goals * 3 })} (${s.value})`;
  ck(e.name, "scores by source", [src(T.directBreakdown.fromPlay), src(T.directBreakdown.placed)], [after(texts, "From play", 1)?.[0] ?? null, after(texts, "Placed balls", 1)?.[0] ?? null]);
  // Scores with no recorded source: their own "Unattributed" entry, only when there are any (as the
  // Full Review direct breakdown; finding EX-1).
  const un = T.directBreakdown.unattributed ?? { scores: 0, goals: 0, value: 0 };
  ck(e.name, "scores by source: unattributed", un.scores > 0 ? src(un) : null, after(texts, "Unattributed", 1)?.[0] ?? null);
  // Legend: the categories present in this scope, in the locked order; marker counts per category.
  const expectCounts = { Goal: T.goals, Point: T.pointScores, "Two-pointer": T.twoPointScores, Wide: T.wides, "Dropped short": T.shotShort, "Hit the post": T.shotPost, "Blocked / saved": T.shotBlockSave };
  const order = Object.keys(expectCounts);
  const legend = legendLabels(e);
  ck(e.name, "legend: exactly the outcomes present, in order", order.filter((k) => expectCounts[k] > 0), legend.map((t) => t.t));
  const legendTop = legend.length ? Math.min(...legend.map((t) => t.y)) - 20 : e.h;
  const onPitch = e.fills.filter((f) => f.box && !f.nested && f.box.cx > 400 && f.box.cy < legendTop && f.box.w >= 15 && f.box.w <= 30);
  const count = (fn, style) => onPitch.filter((f) => f.fn === fn && f.style === style).length;
  const markers = { Goal: count("fill", "#f28c28"), Point: count("fill", "#4ade80"), "Two-pointer": count("fill", "#ffdf00"), Wide: count("stroke", "#ef4444"),
    "Dropped short": count("fill", "#641e39"), "Hit the post": count("stroke", "#94a3b8"), "Blocked / saved": count("fill", "#94a3b8") };
  ck(e.name, "markers on the pitch per category (locked marker set)", expectCounts, markers);
}

function turnovers(e, texts, scope, period, team) {
  const T = L[scope][team];
  ck(e.name, "title and team", ["TURNOVER MAP", name[team]], after(texts, "TURNOVER MAP", 1) ? ["TURNOVER MAP", ...after(texts, "TURNOVER MAP", 1)] : null);
  ck(e.name, "won / lost / balance", [String(T.turnoversWon), String(T.turnoversLost), signed(T.turnoversWon - T.turnoversLost)],
    [after(texts, "WON", 1)?.[0] ?? null, after(texts, "LOST", 1)?.[0] ?? null, after(texts, "BALANCE", 1)?.[0] ?? null]);
  if (period === "FT") {
    const a = L.H1[team], b = L.H2[team];
    ck(e.name, "halves split (won, lost, balance)", [`1st half ${a.turnoversWon}`, `2nd half ${b.turnoversWon}`, `1st half ${a.turnoversLost}`, `2nd half ${b.turnoversLost}`,
      `1st half ${signed(a.turnoversWon - a.turnoversLost)}`, `2nd half ${signed(b.turnoversWon - b.turnoversLost)}`],
      [...(after(texts, "WON", 3)?.slice(1) ?? []), ...(after(texts, "LOST", 3)?.slice(1) ?? []), ...(after(texts, "BALANCE", 3)?.slice(1) ?? [])]);
  }
  // Methods: every row the image lists, mapped to the ledger method (labels are sport / side worded).
  const key = (label) => { const l = label.replace(/^Opposition /, ""); return ({ Dispossessed: "Tackle", Intercepted: "Interception" })[l] ?? l; };
  const rows = (head, n, src) => {
    const i = texts.findIndex((t) => t.startsWith(head));
    if (i < 0) return null;
    const out = {};
    if (texts[i + 1] === "None recorded") out["None recorded"] = true;
    else for (let k = i + 1; k < texts.length - 1 && !/^(LOST BY|Páirc)/.test(texts[k]); k += 2) out[key(texts[k])] = Number(texts[k + 1]);
    const expected = n === 0 ? { "None recorded": true } : Object.fromEntries(Object.entries(src).filter(([m, v]) => v > 0 || m in out));
    return { head: texts[i], expectedHead: `${head} · ${n}`, out, expected };
  };
  const won = rows("WON BY", T.turnoversWon, T.turnoverMethodsWon), lost = rows("LOST BY", T.turnoversLost, T.turnoverMethodsLost);
  ck(e.name, "won-by methods", won ? [won.expectedHead, won.expected] : null, won ? [won.head, won.out] : null);
  ck(e.name, "lost-by methods", lost ? [lost.expectedHead, lost.expected] : null, lost ? [lost.head, lost.out] : null);
  const legend = e.texts.filter((t) => !t.nested && t.x > 400 && /^(Won|Lost)$/.test(t.t));
  const legendTop = legend.length ? Math.min(...legend.map((t) => t.y)) - 20 : e.h;
  const onPitch = e.fills.filter((f) => f.box && !f.nested && f.fn === "fill" && f.box.cx > 400 && f.box.cy < legendTop && f.box.w >= 15);
  ck(e.name, "markers on the pitch (won = purple, lost = orange)", [T.turnoversWon, T.turnoversLost],
    [onPitch.filter((f) => f.style === "#a78bfa").length, onPitch.filter((f) => f.style === "#f97316").length]);
}

// ── Player Analysis (Players tab) ─────────────────────────────────────────────
// Independent expectation: the squad and substitution steps in the fixture, and the ledger's per-player
// table (reference.mjs: `players` = full match, `playersH1` = first half). Groups by jersey number:
// 1 goalkeeper · 2–7 defenders · 8–9 midfielders · 10–15 forwards · 16+ substitutes (squad entries after the
// first fifteen). A starter is shown if named or if it has a recorded action (a named starter with none shows
// zeros); a substitute only through a recorded action in the scope, or — at full time only — if the
// substitution steps leave it on the pitch. Nothing is read from the app's view model.
const groupOfNumber = (n) => (n === 1 ? "goalkeeper" : n <= 7 ? "defenders" : n <= 9 ? "midfielders" : n <= 15 ? "forwards" : "substitutes");
const GROUP_LABEL = { goalkeeper: "Goalkeeper", defenders: "Defender", midfielders: "Midfielder", forwards: "Forward", substitutes: "Substitute" };
function expectedPlayerRows(team, period) {
  const squad = fx.squads[team];
  const table = (period === "HT" ? L.playersH1 : L.players).filter((p) => p.team === team);
  // Known lab-input limitation (BL-L1, browser/known-findings.json): the live picker offers only the winning team's
  // squad on a restart, so the browser run cannot tag the taker of a LOST restart (Match D: D-005, D-029) and enters
  // those events with no player. The ledger keeps the taker (engine truth); here that one action is taken out of the
  // taker's expected row, because the app was never given it. Nothing else is adjusted.
  const untagged = L.facts.filter((f) => f.type === "restart" && f.player && f.player.team === team && f.winner !== team && (period === "FT" || f.half === 1));
  const adj = (p) => {
    const n = untagged.filter((f) => f.player.number === p.number).length;
    return n ? { ...p, actions: p.actions - n, koLost: p.koLost - n } : p;
  };
  const byNum = new Map(table.map((p) => [p.number, adj(p)]));
  const active = new Set(squad.slice(0, 15).map((p) => p.number));
  for (const st of fx.steps) if (st.op === "sub" && st.team === team) { active.delete(st.out); active.add(st.in); }
  // Accuracy, independent of points ÷ shots: the number of scoring facts (goals, points, two-pointers) by the player
  // over the number of shot facts (scores, wides, other shots). Shown only when the player has at least one shot.
  const half1 = (f) => period === "FT" || f.half === 1;
  const scoresBy = (n) => L.facts.filter((f) => f.type === "score" && f.player && f.player.team === team && f.player.number === n && half1(f)).length;
  const rows = [];
  squad.forEach((sq, i) => {
    const rec = byNum.get(sq.number);
    const actions = rec?.actions ?? 0;
    const starter = i < 15;
    const shown = starter ? !!sq.name || actions > 0 : actions > 0 || (period === "FT" && active.has(sq.number));
    if (!shown) return;
    const z = rec ?? { goals: 0, pointsValue: 0, totalValue: 0, attempts: 0, wides: 0, toWon: 0, toLost: 0, koWon: 0, koLost: 0, freesWon: 0, freesConceded: 0, actions: 0 };
    rows.push({ number: sq.number, name: sq.name || "", group: starter ? groupOfNumber(sq.number) : "substitutes", z, scored: scoresBy(sq.number) });
  });
  return rows.sort((a, b) => a.number - b.number);
}

/** ONE CARD PER PLAYER (Player Analysis redesign). The card's drawn texts are read in order, from the independent ledger. */
function playerPage(e, texts, scope, period, team) {
  const teamName = name[team];
  const all = expectedPlayerRows(team, period).filter((r) => r.group === e.group);
  const term = PUCK ? "Puckouts" : "Kickouts";
  const stage = period === "HT" ? "HALF-TIME" : "FULL-TIME";
  ck(e.name, "card count for the group (chips = ledger players of the group)", Math.max(1, all.length), e.pageCount);
  const r = all[e.pageIndex] ?? null;
  ck(e.name, "heading names the stage and the card type", `${stage} · ${e.group === "goalkeeper" ? "GOALKEEPER" : "PLAYER"} ANALYSIS`, texts.find((t) => /· (PLAYER|GOALKEEPER) ANALYSIS$/.test(t)) ?? null);
  ck(e.name, "team name shown", teamName, texts.includes(teamName) ? teamName : null);
  const T = L[scope][team], O = L[scope][other(team)];
  ck(e.name, "scoreline (selected team first, then the named opponent)", `${scoreText(T.score)} (${T.score.total}) v ${name[other(team)]} ${scoreText(O.score)} (${O.score.total})`.replace(/^(\d+-)0?(\d+)/, (m, a, b) => `${a}${b.padStart(2, "0")}`), texts.find((t) => t.includes(" v ")) ?? null);
  // Substitute cards carry the substitute limitation note (list from recorded actions and final squad status; times not captured).
  if (e.group === "substitutes") ck(e.name, "substitutes note: from recorded actions and squad status; substitution times not captured", true, texts.some((t) => /recorded actions/i.test(t) && /substitution times are not captured/i.test(t)));
  else ck(e.name, "limitation note: figures reflect recorded player events only (readable disclaimer)", true, texts.some((t) => /recorded player events/i.test(t)));
  ck(e.name, "no \"Name not recorded\" text and no Net Turnovers, minutes, ratings or rankings", false, texts.some((t) => /name not recorded|net turnover|minutes|rating|ranking/i.test(t)));
  ck(e.name, "image height: outfield 1350, goalkeeper 1920", e.group === "goalkeeper" ? 1920 : 1350, e.h);
  if (!r) {
    // An empty group draws one explanatory card and no statistics.
    ck(e.name, "empty group shows an explicit empty message, no statistics", [true, false], [texts.some((t) => /^No (players|substitutes|goalkeeper) recorded/.test(t)), texts.includes("Shots")]);
    return;
  }
  const z = r.z;
  const idStart = texts.findIndex((t, i) => i > 6 && (t === String(r.number) || t === `#${r.number}`));
  const identity = texts.slice(idStart, idStart + 3);
  ck(e.name, "identity: jersey number, then the recorded name and position (unnamed: number only)", r.name ? [String(r.number), r.name, GROUP_LABEL[e.group]] : [`#${r.number}`, GROUP_LABEL[e.group]], r.name ? identity : identity.slice(0, 2));
  const val = (label, from = 0) => { const j = texts.indexOf(label, from); return j > 0 ? texts[j - 1] : null; };
  const pair = (label) => { const j = texts.indexOf(label); return j < 0 ? null : [texts[j - 1], texts[j]]; };
  const rowOf = (title, labels) => { const j = texts.indexOf(title); return j < 0 ? null : texts.slice(j + 1, j + 5); };
  const shots = String(z.attempts);
  if (e.group === "goalkeeper") {
    const term1 = PUCK ? "PUCKOUT" : "KICKOUT";
    const R = L[scope][team].ownRestarts;
    ck(e.name, "goalkeeper layout: individual statistics section, then team outcomes", true, texts.includes("INDIVIDUAL GOALKEEPER STATISTICS") && texts.includes(`TEAM ${term1} OUTCOMES`));
    ck(e.name, "goalkeeper's own score, shots, wides, actions", [`${z.goals}-${pad2(z.pointsValue)}`, shots, String(z.wides), String(z.actions)],
      [val("Score"), val("Shots"), val("Wides"), val("Actions")]);
    ck(e.name, "goalkeeper's own turnovers and frees (won / lost, won / conceded; large figure above its label)",
      [[String(z.toWon), "Won", String(z.toLost), "Lost"], [String(z.freesWon), "Won", String(z.freesConceded), "Conceded"]], [rowOf("Turnovers"), rowOf("Frees")]);
    ck(e.name, `team ${PUCK ? "puckout" : "kickout"} counts: taken, retained, lost, retention % (ledger ownRestarts)`,
      [String(R.taken), "Taken", String(R.retained), "Retained", String(R.lost), "Lost", R.taken ? `${R.retention.pct}%` : "—", "Retention"],
      texts.slice(texts.indexOf(`TEAM ${term1} OUTCOMES`) + 1, texts.indexOf(`TEAM ${term1} OUTCOMES`) + 9));
    ck(e.name, "map caption", `${term}: ${period === "HT" ? "1st Half" : "1st & 2nd Half Combined"} ↑`, texts.find((t) => /^(Kickouts|Puckouts): 1st/.test(t)) ?? null);
    ck(e.name, "old wording removed (team outcomes, not the goalkeeper's own / Name not recorded)", false, texts.some((t) => /not the goalkeeper's own/.test(t)));
    ck(e.name, "no saves or goals-conceded statistics are shown", false, texts.some((t) => /\bsaves?\b|conceded goals|goals conceded/i.test(t)));
    ck(e.name, `${PUCK ? "puckout" : "kickout"} location note appears only when some locations are missing (the lab records every location)`, false, texts.some((t) => /locations recorded$/.test(t)));
    // Markers: one per own restart (retained cyan / lost pink) in the team's attacking-up frame; positions from ledger facts alone.
    // Pitch frame x 580–1032, y 1062–1784; the drawn pitch is inset inside it (see FRAME_INSET).
    const fr = { x0: 580, y0: 1062, w: 452, h: 722 };
    const drawn = e.fills.filter((f) => !f.nested && f.fn === "fill" && (f.style === "#22d3ee" || f.style === "#fb7185") && f.box && f.box.w >= 15 && f.box.w <= 40 && f.box.cy >= fr.y0 && f.box.cy <= fr.y0 + fr.h && f.box.cx >= fr.x0 && f.box.cx <= fr.x0 + fr.w)
      .map((f) => [f.box.cx, f.box.cy, f.style === "#22d3ee"]);
    const exp = L.facts.filter((f) => f.type === "restart" && f.owner === team && (period === "FT" || f.half === 1)).map((f) => {
      const forHigh = (fx.attackDirection === "right") === (f.half === 1);
      const high = team === "FOR" ? forHigh : !forHigh;
      const along = high ? f.nx : 1 - f.nx, cross = high ? f.ny : 1 - f.ny;
      return [cross, 1 - along, f.winner === team];
    });
    // Drawn centres are turned back into the unit square with the inset the renderer reports (derived from the pitch outline fill).
    const outline = e.fills.filter((f) => !f.nested && f.box && f.box.w > 300 && f.box.cx > 700 && f.box.cy > 1000).sort((a, b) => b.box.w * b.box.h - a.box.w * a.box.h)[0];
    const pr = outline ? { x0: outline.box.cx - outline.box.w / 2, y0: outline.box.cy - outline.box.h / 2, w: outline.box.w, h: outline.box.h } : fr;
    const unit = drawn.map((a) => [(a[0] - pr.x0) / pr.w, (a[1] - pr.y0) / pr.h, a[2]]);
    const used = new Set();
    const tol = 1.5;
    const matched = exp.filter((b) => {
      const i = unit.findIndex((a, k) => !used.has(k) && a[2] === b[2] && Math.abs(a[0] - b[0]) * pr.w <= tol && Math.abs(a[1] - b[1]) * pr.h <= tol);
      if (i >= 0) used.add(i);
      return i >= 0;
    }).length;
    ck(e.name, "markers: retained (cyan) and lost (pink) counts", [R.retained, R.lost], [drawn.filter((m) => m[2]).length, drawn.filter((m) => !m[2]).length]);
    ck(e.name, `markers: every position in the team-attacking-up frame (${period === "FT" ? "both halves in one frame, " : ""}±1.5 px, from ledger facts)`, [exp.length, exp.length], [matched, drawn.length]);
    return;
  }
  // Outfield card
  ck(e.name, "shots, wides and recorded actions", [shots, String(z.wides), String(z.actions)], [val("Shots"), val("Wides"), val("Recorded actions")]);
  const score = `${z.goals}-${pad2(z.pointsValue)}`;
  ck(e.name, "score G-PP and points (ledger goals, points value, total value)", [score, `${z.totalValue} ${z.totalValue === 1 ? "point" : "points"}`], [texts[texts.findIndex((t) => /^\d+ points?$/.test(t)) - 1] ?? null, texts.find((t) => /^\d+ points?$/.test(t)) ?? null]);
  if (z.attempts > 0) {
    const pc = `${Math.round((r.scored / z.attempts) * 100)}%`;
    ck(e.name, "shooting accuracy: percentage above the bar and \"N of M shots scored\", derived from ledger facts (not points ÷ shots)", [pc, `${r.scored} of ${z.attempts} ${z.attempts === 1 ? "shot" : "shots"} scored`, "Shooting accuracy"], [texts.find((t) => /^\d+%$/.test(t)) ?? null, texts.find((t) => /^\d+ of \d+ shots? scored$/.test(t)) ?? null, texts.find((t) => t === "Shooting accuracy") ?? null]);
    // The bar itself: equal segments, scoring (green) first then missing (pink); above 20 shots two proportional parts.
    const barFills = e.fills.filter((f) => !f.nested && f.box && f.box.h === 30 && f.box.cx > 540 && (f.style === "#4ade80" || f.style === "#fb7185"));
    const greens = barFills.filter((f) => f.style === "#4ade80"), pinks = barFills.filter((f) => f.style === "#fb7185");
    if (z.attempts <= 20) {
      ck(e.name, "accuracy bar: one segment per shot — green for scoring shots, pink for the rest", [r.scored, z.attempts - r.scored], [greens.length, pinks.length]);
      const ordered = [...barFills].sort((a, b) => a.box.cx - b.box.cx);
      ck(e.name, "accuracy bar: segments grouped by outcome (all green before any pink), equal width", [true, true], [ordered.every((f, i) => i === 0 || !(f.style === "#4ade80" && ordered[i - 1].style === "#fb7185")), new Set(barFills.map((f) => Math.round(f.box.w))).size <= 2]);
    } else {
      ck(e.name, "accuracy bar: continuous, one proportional part per outcome", [r.scored > 0 ? 1 : 0, r.scored < z.attempts ? 1 : 0], [greens.length, pinks.length]);
    }
  } else {
    ck(e.name, "no shots: the accuracy bar is omitted and the card says so", [false, true], [texts.some((t) => t === "Shooting accuracy" || /^\d+%$/.test(t) || /shots? scored$/.test(t)), texts.includes("No shots recorded")]);
  }
  ck(e.name, `turnovers, ${PUCK ? "puckouts" : "kickouts"} and frees (large figure above Won / Lost / Conceded)`,
    [[String(z.toWon), "Won", String(z.toLost), "Lost"], [String(z.koWon), "Won", String(z.koLost), "Lost"], [String(z.freesWon), "Won", String(z.freesConceded), "Conceded"]],
    [rowOf("Turnovers"), rowOf(term), rowOf("Frees")]);
}

const playerPageNames = (periods) => periods.flatMap((period) => ["home", "away"].flatMap((tm) => ["goalkeeper", "defenders", "midfielders", "forwards", "substitutes"].flatMap((group) => {
  const n = expectedPlayerRows(tm === "away" ? "OPP" : "FOR", period).filter((r) => r.group === group).length;
  return Array.from({ length: Math.max(1, n) }, (_, k) => `players-${group}-p${k + 1}-${period}-${tm}`);
})));
const expectedPages = cap.source === "live" && cap.matchState === "HALF_TIME"
  ? ["dashboard-HT", "scoring-HT-home", "scoring-HT-away", "turnovers-HT-home", "turnovers-HT-away", ...playerPageNames(["HT"])]
  : ["dashboard-HT", "dashboard-FT", "scoring-HT-home", "scoring-HT-away", "scoring-FT-home", "scoring-FT-away", "turnovers-HT-home", "turnovers-HT-away", "turnovers-FT-home", "turnovers-FT-away", ...playerPageNames(["HT", "FT"])];
// Inventory (C4R hardening): every export the match state allows, the live Share Summary PNG
// included. A capture that is missing, failed or drew nothing (no text, no size) is not produced.
const produced = (e) => !!(e && e.texts && e.texts.length && e.w > 0 && e.h > 0);
const expectedInventory = cap.source === "live" ? [...expectedPages, "summary-HT"] : expectedPages;
ck("-", "every export the match state allows was produced (Match Analysis PNGs; live: Share Summary PNG)", expectedInventory,
  [...cap.exports.filter(produced).map((e) => e.name), ...(cap.source === "live" && produced(cap.summary) ? ["summary-HT"] : [])]);
ck("-", "no page error while rendering", [], cap.pageErrors);
if (cap.source === "saved") ck("-", "viewing the saved match wrote nothing to storage", true, cap.storageUnchanged);
for (const e of cap.exports) {
  if (!e.texts) continue;
  const texts = e.texts.filter((t) => !t.nested).map((t) => t.t);
  const scope = e.period === "HT" ? "H1" : "FULL";
  const team = e.team === "away" ? "OPP" : "FOR";
  layout(e);
  wording(e, texts);
  if (e.page === "dashboard") dashboard(e, texts, scope, e.period);
  if (e.page === "scoring") scoring(e, texts, scope, e.period, team);
  if (e.page === "turnovers") turnovers(e, texts, scope, e.period, team);
  if (e.page === "players") playerPage(e, texts, scope, e.period, team);
}
// Saved Review → Intelligence Pack (IP-1, final release): three cards. Restart wording is the
// sport's own term in every label; the restart, turnover and possession-free counts and the
// scoreline come from the ledger. (The "produced" G-PP lines are not compared here: the ledger
// counts point scores, the cards a points value; see docs/OBSERVATIONS.md, IP-1.)
if (cap.source === "saved") {
  const cards = cap.pack?.cards ?? [];
  ck("-", "Intelligence Pack: all three cards were produced", ["pack-restarts", "pack-turnovers-frees", "pack-impact"], cards.filter(produced).map((c) => c.name));
  const TERM = PUCK ? "Puckouts" : "Kickouts";
  const home = fx.homeTeam, away = fx.awayTeam;
  const ofp = (num, den) => `${num} of ${den}  (${den ? Math.round((100 * num) / den) : 0}%)`;
  for (const c of cards.filter(produced)) {
    const e = { ...c };
    const texts = e.texts.filter((t) => !t.nested).map((t) => t.t);
    const scope = texts.includes("HALF TIME") ? "H1" : "FULL";
    const F = L[scope].FOR, O = L[scope].OPP, P = L[scope].possession;
    layout(e);
    wording(e, texts);
    ck(e.name, "team names", `${home}  ·  ${away}`, texts.find((t) => t.includes("  ·  ") && t.startsWith(home)) ?? null);
    if (c.name === "pack-restarts") {
      ck(e.name, `restart term: "<TEAM> ${TERM.toUpperCase()}" heads each team's restarts`,
        [F.ownRestarts.taken > 0 ? 2 : 0, O.ownRestarts.taken > 0 ? 2 : 0],
        [texts.filter((t) => t === `${home.toUpperCase()} ${TERM.toUpperCase()}`).length, texts.filter((t) => t === `${away.toUpperCase()} ${TERM.toUpperCase()}`).length]);
      if (F.ownRestarts.taken > 0) {
        ck(e.name, `${home} retained own restarts`, [ofp(F.ownRestarts.retained, F.ownRestarts.taken)], after(texts, `${home} retained`));
        ck(e.name, `${away} won ${home}'s restarts`, [ofp(F.ownRestarts.lost, F.ownRestarts.taken)], after(texts, `${away} won it`));
      }
      if (O.ownRestarts.taken > 0) {
        ck(e.name, `${home} won ${away}'s restarts`, [ofp(O.ownRestarts.lost, O.ownRestarts.taken)], after(texts, `${home} won it`));
        ck(e.name, `${away} retained own restarts`, [ofp(O.ownRestarts.retained, O.ownRestarts.taken)], after(texts, `${away} retained`));
      }
      ck(e.name, "scoreline", [scoreText(F.score), scoreText(O.score)], texts.filter((t) => /^\d+-\d+$/.test(t)).slice(0, 2));
    }
    if (c.name === "pack-turnovers-frees") {
      ck(e.name, "turnovers won / lost", [String(P.turnoverWon.count), String(P.turnoverLost.count)], [after(texts, "TURNOVERS WON")?.[0] ?? null, after(texts, "TURNOVERS LOST")?.[0] ?? null]);
      ck(e.name, "possession frees won / conceded", [String(P.freeWon.count), String((P.freeLost ?? P.freeConceded).count)], [after(texts, "POSSESSION FREES WON")?.[0] ?? null, after(texts, "FREES CONCEDED")?.[0] ?? null]);
    }
    if (c.name === "pack-impact") {
      ck(e.name, `restart term: "${TERM.toUpperCase()}" source row and "${TERM.slice(0, -1)} wins" contest row`, [true, true], [texts.includes(TERM.toUpperCase()), texts.includes(`${TERM.slice(0, -1)} wins`)]);
      ck(e.name, `${TERM.slice(0, -1)} wins (both teams, of all restarts)`, [`${home}: ${F.restartShare.num}/${F.restartShare.den}  ·  ${away}: ${O.restartShare.num}/${O.restartShare.den}`], after(texts, `${TERM.slice(0, -1)} wins`));
      ck(e.name, "turnovers won (both teams)", [`${home} won ${F.turnoversWon}  ·  ${away} won ${O.turnoversWon}`], after(texts, "Turnovers"));
      ck(e.name, "possession frees won (both teams)", [`${home} won ${F.freesWon}  ·  ${away} won ${O.freesWon}`], after(texts, "Possession frees"));
      ck(e.name, "scoreline", [scoreText(F.score), scoreText(O.score)], texts.filter((t) => /^\d+-\d+$/.test(t)).slice(0, 2));
    }
  }
}
// Live Share Summary PNG (half-time): read as rows "<label> | <home> | <away>".
if (cap.summary) {
  const e = { ...cap.summary, name: "summary-HT" };
  const texts = e.texts.filter((t) => !t.nested).map((t) => t.t);
  const row = (label) => { const i = texts.indexOf(label); return i < 0 ? null : [texts[i + 1], texts[i + 2]]; };
  const both = (f) => [String(f(L.H1.FOR)), String(f(L.H1.OPP))];
  layout(e);
  ck(e.name, "home and away score", [scoreText(L.H1.FOR.score), scoreText(L.H1.OPP.score)].map((t) => t.replace(/-0(\d)$/, "-$1")), texts.filter((t) => /^\d+-\d+$/.test(t)).slice(0, 2));
  ck(e.name, "Shots (all attempts)", both((T) => T.attempts), row("Shots"));
  ck(e.name, "Scores", both((T) => T.scoresCount), row("Scores"));
  ck(e.name, "Goals", both((T) => T.goals), row("Goals"));
  ck(e.name, "Points (one-point scores)", both((T) => T.pointScores), row("Points"));
  ck(e.name, "Wides", both((T) => T.wides), row("Wides"));
  ck(e.name, "Conversion", both((T) => pct(T.conversion.num, T.conversion.den)), row("Conversion"));
  // The end-line-free column is the 45s / 65s the team won (ledger fortyFivesWon); hurling calls it 65.
  const endLabel = fx.sport === "hurling" ? "Short/Post/65/Blk" : "Short/Post/45/Blk";
  ck(e.name, "Short / Post / 45 (65) / Blocked", both((T) => `${T.shotShort}/${T.shotPost}/${T.fortyFivesWon}/${T.shotBlockSave}`), row(endLabel));
  ck(e.name, "restarts won", both((T) => T.restartsWon), row("Restart Share Won"));
  ck(e.name, "restarts lost", both((T) => T.restartsLost), row("Restart Share Conceded"));
  ck(e.name, "restart share", both((T) => `${T.restartShare.pct}%`), row("Restart Share"));
  ck(e.name, "restarts won clean / from a break", both((T) => `${T.restartMethods.wonClean}/${T.restartMethods.wonBreak}`), row("Clean / Break Won") ?? row("Clean / Break"));
  ck(e.name, "restarts won / lost from a foul", both((T) => `${T.restartMethods.wonFoul}/${T.restartMethods.lostFoul}`), row("Foul Won / Conceded"));
  ck(e.name, "turnovers won", both((T) => T.turnoversWon), row("Won"));
  ck(e.name, "turnovers lost", both((T) => T.turnoversLost), row("Lost"));
  // A row is one figure (Tackle + Press …, the Full Review Match Summary definition) or, in the
  // older card, a "first/second" pair: read the method's own part either way. Event Stats records no
  // Press or Swarm, so the figure is the ledger's Tackle / Interception count.
  const part = (r, i) => (r ?? []).map((v) => (v.includes("/") ? v.split("/")[i] : v));
  ck(e.name, "turnovers won by tackle", both((T) => T.turnoverMethodsWon.Tackle), part(row("Tackle / Press"), 0));
  ck(e.name, "turnovers won by interception", both((T) => T.turnoverMethodsWon.Interception), part(row("Swarm / Intercept"), 1));
  // "Slack KP / HP": balls lost through the team's own kick-pass and hand-pass errors, one figure
  // (the Full Review Match Summary "Slack KP / HP" definition).
  ck(e.name, "turnovers lost by kick-pass / hand-pass error", both((T) => T.turnoverMethodsLost["KP Error"] + T.turnoverMethodsLost["HP Error"]),
    (row("Slack KP / HP") ?? []).map((v) => (v.includes("/") ? v.split("/").reduce((a, x) => a + Number(x), 0) : Number(v))).map(String));
  ck(e.name, "frees for / against", [...both((T) => T.freesWon), ...both((T) => T.freesConceded)], [...(row("Frees For") ?? []), ...(row("Frees Against") ?? [])]);
  ck(e.name, "placed attempts / scores", [...both((T) => T.placed.attempts), ...both((T) => T.placed.scores)], [...(row("Placed Attempts") ?? []), ...(row("Placed Scores") ?? [])]);
  const cards = (T) => T.cards.yellow + T.cards.sinBin + T.cards.red;
  ck(e.name, "discipline shown when cards were given", cards(L.H1.FOR) + cards(L.H1.OPP) > 0, texts.includes("Discipline"));
  if (cards(L.H1.FOR) + cards(L.H1.OPP) > 0) {
    // The sport's sanctions (rules table / LGFA Rule 327 reading in the ledger): sin bins where the
    // sport has them, otherwise Yellow / Red.
    const withSinBin = !PUCK || L.H1.FOR.cards.sinBin + L.H1.OPP.cards.sinBin > 0;
    const label = withSinBin ? "Yellow / Sin Bin / Red" : "Yellow / Red";
    ck(e.name, `discipline: ${label}`, both((T) => (withSinBin ? `${T.cards.yellow}/${T.cards.sinBin}/${T.cards.red}` : `${T.cards.yellow}/${T.cards.red}`)), row(label));
  }
  const words = [];
  if (PUCK && texts.some((t) => /kick/i.test(t))) words.push(...texts.filter((t) => /kick/i.test(t)));
  if (fx.sport === "hurling" && texts.includes("2PT")) words.push("2PT (hurling has no two-point score)");
  if (fx.sport === "hurling" && texts.includes("Short/Post/45/Blk")) words.push("Short/Post/45/Blk (hurling's end-line free is a 65)");
  if (fx.sport !== "hurling" && texts.includes("Short/Post/65/Blk")) words.push("Short/Post/65/Blk (the end-line free is a 45 here)");
  if (fx.sport === "camogie" && texts.includes("2PT")) words.push("2PT (camogie's two-pointer is the sideline two-pointer)");
  ck(e.name, "terminology: sport wording", [], words);
}
const failed = checks.filter((c) => !c.pass);
writeFileSync(outPath, JSON.stringify({ match: fx.matchId, sport: fx.sport, source: cap.source, ledger: ledgerPath.split("/").pop(), total: checks.length, failed: failed.length, checks }, null, 1));
console.log(`${fx.matchId} ${cap.source}: ${checks.length - failed.length}/${checks.length} export checks passed`);
for (const f of failed) console.log(`FAIL [${f.png}] ${f.check}: expected ${JSON.stringify(f.expected)} | actual ${JSON.stringify(f.actual)}`.slice(0, 400));
