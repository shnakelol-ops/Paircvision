// Stage 2 surface checks. Expected values come only from the independent reference
// (lab/event-stats/scripts/reference.mjs) or from a stated relation between two
// runs of the app. "drawn" checks read the text the app actually draws; "model"
// checks read a report builder's result.
import { isDeepStrictEqual } from "node:util";
import { buildLedger } from "../../lab/event-stats/scripts/reference.mjs";
import { buildHtFtDashboardView } from "../../src/pro-tagger/dashboard/htFtDashboardView";
import { buildTurnoverMapView } from "../../src/pro-tagger/dashboard/turnoverMapView";
import { toEventStatsReportEvents } from "../../src/pro-tagger/pro-tagger-review-adapter";
import { computeTargetResults } from "../../src/stats/matchTargets";
import { buildQuickReviewMatchOverview } from "../../src/stats/reporting/quickReviewMatchOverview";
import { buildQuickReviewSegmentBreakdown } from "../../src/stats/reporting/quickReviewSegmentBreakdown";
import { capture, eraFixture, source, type Representation } from "./capture";
import { mirrorFixture, sides, type Fixture, type Side } from "./generator";
import { after, fullReview, nums, page, shareCard, snapshot, type Doc } from "./drawn";
import type { Check, Rule } from "./properties";

export type Lane = Exclude<Representation, "hypothetical" | "e1-may2026">;
type Frac = { num: number; den: number; pct: number | null };
const text = (f: Frac) => (f.den ? `${f.num} (${f.pct}%)` : String(f.num));
const pctText = (num: number, den: number) => (den ? `${Math.round((num / den) * 100)}%` : "—");
const R = { same: "SAME_METRIC", mirror: "MIRROR", buckets: "BUCKETS", score: "SCORING", unknown: "UNKNOWN" } as const;
const pdf = "src/stats/reviewPdfExport.ts";

/**
 * Restart-origin score, as production documents it (src/stats/chains/kickout-phase.ts):
 * the restart winner's score inside the unbroken possession. Written here from match
 * facts; it is a transcription of that rule, NOT an independent definition. The
 * reference oracle's looser rule (any winner score within 90 s, before the next
 * restart) is checked separately and reported as a contract conflict.
 */
export function restartPhase(f: Fixture) {
  const taps = f.steps.map(x => x.ev), at = (e: (typeof taps)[number]) => (e.half - 1) * 3600 + e.clock;
  const tally = { FOR: { won: 0, wonScored: 0, lost: 0, lostScored: 0 }, OPP: { won: 0, wonScored: 0, lost: 0, lostScored: 0 } };
  taps.forEach((k, i) => {
    if (k.family !== "RESTART") return;
    let scored = false;
    for (const g of taps.slice(i + 1)) {
      if (at(g) - at(k) > 90 || g.family === "RESTART" || g.family === "TURNOVER") break;
      if (g.family === "DISCIPLINE") continue;
      if (g.row !== k.row) break;
      if (g.family === "GOAL" || g.family === "POINT" || g.family === "TWO_POINT") { scored = true; break; }
      if (g.family === "WIDE") break;
    }
    for (const s of sides) {
      const t = tally[s];
      if (k.row === s) { t.won++; if (scored) t.wonScored++; } else { t.lost++; if (scored) t.lostScored++; }
    }
  });
  const frac = (num: number, den: number): Frac => ({ num, den, pct: den ? Math.round((num / den) * 100) : null });
  return { won: frac(tally.FOR.wonScored, tally.FOR.won), lost: frac(tally.FOR.lostScored, tally.FOR.lost) };
}

export async function surfaceChecks(f: Fixture, lane: Lane, only?: (id: string) => boolean): Promise<{ checks: Check[]; errors: string[] }> {
  const checks: Check[] = [], errors: string[] = [];
  const prefix = `surface.${lane}`;
  const truthFixture = eraFixture(f, lane);
  const L = buildLedger(truthFixture) as any;
  const T: Record<Side, any> = { FOR: L.FULL.FOR, OPP: L.FULL.OPP };
  const C = L.FULL.chains;
  const name: Record<Side, string> = { FOR: f.homeTeam, OPP: f.awayTeam };
  const events = capture(f, lane);
  const ownKnown = lane !== "legacy-v2-noowner";
  const restarts = T.FOR.restartShare.den;
  const phase = restartPhase(truthFixture);

  const eq = (id: string, rule: Rule, sourceFile: string, scope: string, expected: unknown, actual: () => unknown) => {
    const full = `${prefix}.${id}`;
    if (only && !only(full)) return;
    try {
      const value = actual();
      checks.push({ id: full, rule, source: sourceFile, scope, classification: lane === "current" ? "current-capture" : "legacy-compatible", expected, actual: value, pass: isDeepStrictEqual(expected, value) });
    } catch (error) { errors.push(`${full} ${scope}: ${(error as Error).message}`); }
  };
  const produce = async (what: string, make: () => Promise<Doc>): Promise<Doc | null> => {
    try { return await make(); } catch (error) { errors.push(`${prefix}.${what}: ${(error as Error).message}`); return null; }
  };

  const full = await produce("fullReview", () => fullReview(f, events));
  const snap = await produce("snapshot", () => snapshot(f, events));
  const card = await produce("shareCard", () => shareCard(f, events));

  // A match with no events: these pages must say so and print no figures.
  if (events.length === 0) {
    for (const title of ["Zone Analysis", "Intelligence Summary"]) if (full)
      eq("empty.noData", R.unknown, pdf, title, true, () => page(full, title).includes("No match data recorded"));
    return { checks, errors };
  }

  if (full) {
    // ── Match Summary: two columns, home first ──
    for (const [i, s] of sides.entries()) {
      const t = T[s], P = () => page(full, "Match Summary"), n = (label: string) => () => after(P(), label, i);
      eq("summary.score", R.score, pdf, s, [String(t.goals), String(t.score.points), String(t.twoPointScores), String(t.score.total)],
        () => ["Goals", "Points", "2-Pointers", "Total Score"].map(l => after(P(), l, i)));
      eq("summary.attempts", R.same, pdf, s, [String(t.attempts), String(t.wides)], () => [n("Shots")(), n("Wides")()]);
      eq("summary.turnovers", R.same, pdf, s, [String(t.turnoversWon), String(t.turnoversLost)], () => [n("T/O Won")(), n("T/O Lost")()]);
      // Pins the Match Summary side of conflict C2, so the accepted label clash cannot hide a wrong number.
      eq("summary.ocStripped", R.same, pdf, s, String(t.turnoverMethodsLost.Overcarried), n("OC / Stripped"));
      eq("summary.frees", R.same, pdf, s, [String(t.freesWon), String(t.freesConceded)], () => [n("Frees Won")(), n("Frees Conceded")()]);
      eq("summary.restarts", R.same, pdf, s, [String(t.restartsWon), String(t.restartsLost)], () => [n("Restart Share Won")(), n("Restart Share Conceded")()]);
      eq("summary.restartShareLabel", R.unknown, pdf, s, pctText(t.restartsWon, restarts), n("Restart Share"));
    }

    // ── Zone Analysis headline counts ──
    const zone = (label: string) => () => Number(after(page(full, "Zone Analysis"), label));
    eq("zone.scores", R.same, `${pdf} makeZoneAnalysisPage`, "FOR", T.FOR.scoresCount, zone("Scores"));
    eq("zone.scoresAgainst", R.same, `${pdf} makeZoneAnalysisPage`, "OPP", T.OPP.scoresCount, zone("Scores Against"));
    eq("zone.turnoversWon", R.same, `${pdf} makeZoneAnalysisPage`, "FOR", T.FOR.turnoversWon, zone("Turnovers Won"));
    eq("zone.oppositionGains", R.same, `${pdf} makeZoneAnalysisPage`, "FOR", T.FOR.turnoversLost, zone("Opposition Gains"));

    // ── Turnover Analysis page ──
    const TA = () => page(full, "Turnover Analysis");
    const map = `${pdf} makeTurnoverVisualPage`;
    eq("turnoverPage.totals", R.same, map, "FOR", [T.FOR.turnoversWon, T.FOR.turnoversLost],
      () => [Number(after(TA(), `${name.FOR} Won`)), Number(after(TA(), `${name.OPP} Won`))]);
    eq("turnoverPage.wonToScore", R.same, map, "FOR", text(C.FOR.turnoverWonToScore), () => after(TA(), "Won → Score (origin)", 0));
    eq("turnoverPage.wonToShot", R.same, map, "FOR", text(C.FOR.turnoverWonToAttempt), () => after(TA(), "Won → Shot attempt", 0));
    eq("turnoverPage.damageScore", R.same, map, "FOR", text(C.FOR.turnoverLostToScoreAgainst), () => after(TA(), "Lost → Score against (origin)"));
    eq("turnoverPage.damageShot", R.same, map, "FOR", text(C.FOR.turnoverLostToAttemptAgainst), () => after(TA(), "Lost → Shot against"));
    eq("turnoverPage.oppWonToScore", R.mirror, map, "OPP", text(C.OPP.turnoverWonToScore), () => after(TA(), "Won → Score (origin)", 1));
    const m = T.FOR.turnoverMethodsWon;
    eq("turnoverPage.howWon", R.buckets, map, "FOR",
      [m.Tackle, m.Interception, 0, m["HP Error"] + m["KP Error"], m.Overcarried, 0, 0, 0],
      () => ["Tackle / Press", "Swarm / Intercept", "Unforced error", "Slack pass", "Overcarried / Stripped", "Opposition error", "Forced error", "Method not recorded"].map(l => Number(after(TA(), l))));

    eq("crossPage.overcarriedLabel", R.same, `${pdf} Match Summary vs makeTurnoverVisualPage`, "FOR",
      after(page(full, "Match Summary"), "OC / Stripped", 0), () => after(TA(), "Overcarried / Stripped"));

    // ── Turnover Chain Analysis ──
    const TC = () => page(full, "Turnover Chain Analysis");
    for (const [i, s] of sides.entries()) {
      eq("turnoverChain.gained", R.same, `${pdf} turnoverChainModel`, s, String(T[s].turnoversWon), () => T[s].turnoversWon ? after(TC(), "Turnovers won / gained", sides.slice(0, i).filter(x => T[x].turnoversWon).length) : "0");
      eq("turnoverChain.toScore", R.same, `${pdf} turnoverChainModel`, s, T[s].turnoversWon ? text(C[s].turnoverWonToScore) : "none",
        () => T[s].turnoversWon ? after(TC(), "→ Origin score", sides.slice(0, i).filter(x => T[x].turnoversWon).length) : "none");
    }
    if (T.FOR.turnoversWon + T.OPP.turnoversWon > 0) for (const s of sides) {
      const word = s === "FOR" ? "OPP" : "FOR";
      const label = (what: string) => `${name[s]} lost → ${word} ${what}`;
      eq(`turnoverChain.damage.${s === "FOR" ? "home" : "away"}`, R.mirror, `${pdf} turnoverChainModel`, s,
        [text(C[s].turnoverLostToScoreAgainst), text(C[s].turnoverLostToAttemptAgainst)],
        () => [after(TC(), label("scored")), after(TC(), label("shot"))]);
    }

    // ── Restart figures ──
    const IS = () => page(full, "Intelligence Summary");
    eq("intelligence.restartShare", R.mirror, `${pdf} makeTacticalIntelligencePage`, "BOTH",
      [pctText(T.FOR.restartsWon, restarts), pctText(T.OPP.restartsWon, restarts)],
      () => [after(IS(), "Restart Share", 0), nthAfter(IS(), "Restart Share", 2)]);
    if (restarts) {
      eq("intelligence.winsToScore", R.same, `${pdf} makeTacticalIntelligencePage`, "FOR", pctText(phase.won.num, phase.won.den), () => after(IS(), "Kickout wins → origin score"));
      eq("intelligence.lossesToScore", R.same, `${pdf} makeTacticalIntelligencePage`, "FOR", pctText(phase.lost.num, phase.lost.den), () => after(IS(), "Kickout losses → origin score against"));
      const RC = () => page(full, "Restart Chain Analysis");
      eq("restartChain.wonToScore", R.same, `${pdf} kickoutChainModel`, "FOR", phase.won.den ? text(phase.won) : "0 (—)", () => after(RC(), "Won → Score (origin)"));
      eq("restartChain.lostToScore", R.same, `${pdf} kickoutChainModel`, "FOR", phase.lost.den ? text(phase.lost) : "0 (—)", () => after(RC(), "Lost → Score Against (origin)"));
      eq("restartOrigin.referenceDefinition", R.same, `${pdf} kickoutChainModel`, "FOR",
        [text(C.FOR.restartWonToScore), text(C.FOR.restartLostToScoreAgainst)],
        () => [after(RC(), "Won → Score (origin)"), after(RC(), "Lost → Score Against (origin)")]);
      const OF = () => page(full, "Opposition Facts");
      eq("oppositionFacts.restartShare", R.same, `${pdf} makeOppositionFactsPage`, "OPP", `${T.OPP.restartsWon} of ${restarts}`, () => after(OF(), "Restart Share won by OPP"));
    }
    if (T.FOR.turnoversWon + T.FOR.turnoversLost > 0) {
      eq("intelligence.turnoverWinsToScore", R.same, `${pdf} makeTacticalIntelligencePage`, "FOR", pctText(C.FOR.turnoverWonToScore.num, C.FOR.turnoverWonToScore.den), () => after(IS(), "Turnover wins → origin score"));
      eq("intelligence.turnoverLossesToScore", R.same, `${pdf} makeTacticalIntelligencePage`, "FOR", pctText(C.FOR.turnoverLostToScoreAgainst.num, C.FOR.turnoverLostToScoreAgainst.den), () => after(IS(), "Turnover losses → origin score against"));
    }

    // ── Game Segments: TOTAL row, and the three segment rows must add up to it ──
    const GS = () => page(full, "Game Segments Breakdown");
    for (const [h, half] of ([["H1", "FIRST HALF"], ["H2", "SECOND HALF"]] as const)) {
      if (!truthFixture.steps.some(x => `H${x.ev.half}` === h)) continue;
      const row = (label: string): string[] => {
        const t = GS(), from = t.indexOf(half), i = t.indexOf(label, from);
        if (from < 0 || i < 0) throw Error(`Segment row missing: ${half} ${label}`);
        return t.slice(i + 1, i + 11);
      };
      for (const [i, s] of sides.entries()) {
        const t = L[h][s], cells = (r: string[]) => r.slice(i * 5, i * 5 + 5);
        const wl = (v: string) => v.split(/[-/]/).map(x => Number(x.trim()));
        const figures = (r: string[]) => { const c = cells(r); return [Number(c[0].match(/\((\d+)\)/)![1]), ...wl(c[1]), ...wl(c[2]), Number(c[3]), ...wl(c[4])]; };
        const want = [t.score.total, t.attempts, t.wides, t.restartsWon, t.restartsLost, t.turnoversWon - t.turnoversLost, t.freesWon, t.freesConceded];
        const scope = `${h} ${s}`;
        eq("gameSegments.total", R.same, `${pdf} makeSegmentsPage`, scope, want, () => figures(row("TOTAL")));
        eq("gameSegments.sum", R.buckets, `${pdf} makeSegmentsPage`, scope, want, () => {
          const t0 = GS().slice(GS().indexOf(half));
          const labels = ["Early", "Mid", "Late"].map(w => t0.find(x => x.startsWith(w))!);
          return labels.map(l => figures(row(l))).reduce((a, b) => a.map((v, k) => v + b[k]));
        });
      }
    }

    // ── By-half figures on the chain pages ──
    for (const [i, s] of sides.entries()) {
      if (!T[s].turnoversWon) continue;
      const at = sides.slice(0, i).filter(x => T[x].turnoversWon).length;
      for (const h of ["H1", "H2"] as const)
        eq("turnoverChain.halfWon", R.same, `${pdf} turnoverChainModel`, `${h} ${s}`, String(L[h][s].turnoversWon),
          () => after(page(full, "Turnover Chain Analysis"), `${h[1]}H — Turnovers won`, at));
    }
    if (restarts) for (const h of ["H1", "H2"] as const) {
      const n = h[1], t = L[h].FOR, den = t.restartShare.den;
      const RC = () => page(full, "Restart Chain Analysis");
      eq("restartChain.halfWonLost", R.same, `${pdf} kickoutChainModel`, h, `${t.restartsWon} / ${t.restartsLost}`, () => after(RC(), `${n}H — Won / Lost`));
      eq("restartChain.halfShare", R.unknown, `${pdf} kickoutChainModel`, h, pctText(t.restartsWon, den), () => after(RC(), `${n}H — Restart Share`));
      const halfPhase = restartPhase({ ...truthFixture, steps: truthFixture.steps.filter(x => `H${x.ev.half}` === h) });
      eq("restartChain.halfWonToScore", R.same, `${pdf} kickoutChainModel`, h, String(halfPhase.won.num), () => after(RC(), `${n}H — Won → Score (origin)`));
    }

    // ── Opposition Facts ──
    if (T.FOR.turnoversLost)
      eq("oppositionFacts.turnoversGifted", R.mirror, `${pdf} buildOppositionFactsContent`, "FOR", String(T.FOR.turnoversLost), () => after(page(full, "Opposition Facts"), "Turnovers Gifted"));

    if (lane === "current") {
      const facts = truthFixture.steps.map(x => x.ev);
      // ── T1  Match Summary: every remaining row, home column then away column ──
      for (const [i, s] of sides.entries()) {
        const t = T[s], m = t.restartMethods, lost = t.turnoverMethodsLost, won = t.turnoverMethodsWon, placed = t.directBreakdown.placed;
        const net = t.turnoversWon - t.turnoversLost;
        const rows: [string, Rule, number | string][] = [
          ["Short", R.same, t.shotShort], ["Post", R.same, t.shotPost], ["Block / Save", R.same, t.shotBlockSave],
          ["45", R.same, facts.filter(e => e.family === "FORTY_FIVE" && e.row === s).length],
          ["Conversion", R.same, pctText(t.conversion.num, t.conversion.den)],
          ["Restart Share — Clean Won", R.buckets, m.wonClean], ["Restart Share — Break Won", R.buckets, m.wonBreak], ["Restart Share — Foul Won", R.buckets, m.wonFoul],
          ["Restart Share — Clean Lost", R.buckets, m.lostClean], ["Restart Share — Break Lost", R.buckets, m.lostBreak], ["Restart Share — Foul Conceded", R.buckets, m.lostFoul],
          // Today's restart buttons are Clean / Break / Foul, so nothing can be recorded as dead.
          ["Dead Ball Won", R.same, 0], ["Kicked Dead", R.same, 0],
          ["Tackle / Press", R.buckets, won.Tackle], ["Swarm / Int.", R.buckets, won.Interception], ["Unforced", R.buckets, 0],
          ["Slack KP / HP", R.buckets, lost["HP Error"] + lost["KP Error"]],
          ["Placed Attempts", R.score, placed.attempts], ["Placed Scores", R.score, placed.scores], ["Placed Points", R.score, placed.value], ["Placed Misses", R.score, placed.attempts - placed.scores],
        ];
        for (const [label, rule, want] of rows)
          eq(`matchSummary.${label}`, rule, pdf, s, String(want), () => summaryCell(page(full, "Match Summary"), label, i));
        // Compared by value: the page writes a level balance as "+0".
        eq("matchSummary.Net T/O", R.same, pdf, s, net, () => Number(after(page(full, "Match Summary"), "Net T/O", i)));
      }

      // ── T2  Opposition Facts scoring profile ──
      const line = (x: any) => `${x.goals}-${String(x.total - 3 * x.goals).padStart(2, "0")} (${x.total})`;
      if (T.OPP.score.total > 0) {
        for (const [label, want] of [["1st Half", line(L.H1.OPP.score)], ["2nd Half", line(L.H2.OPP.score)], ["Goals", String(T.OPP.score.goals)],
          ["Points (incl. frees & 2-pointers)", String(T.OPP.score.total - 3 * T.OPP.score.goals)]] as const)
          eq(`oppositionFacts.${label}`, R.score, `${pdf} buildOppositionFactsContent`, "OPP", want, () => after(page(full, "Opposition Facts"), label));
      }

      // ── T3  Turnover Chain: how turnovers were won ──
      const methodRows = ["Tackle / Press", "Swarm / Intercept", "Opposition unforced error", "Opposition slack pass"];
      for (const [i, s] of sides.entries()) {
        if (!T[s].turnoversWon) continue;
        const at = sides.slice(0, i).filter(x => T[x].turnoversWon).length, mw = T[s].turnoverMethodsWon;
        const drawn = () => methodRows.map(l => Number(after(page(full, "Turnover Chain Analysis"), l, at)));
        const want = [mw.Tackle, mw.Interception, 0, mw["HP Error"] + mw["KP Error"]];
        methodRows.forEach((l, k) => eq(`turnoverChain.method.${l}`, R.same, `${pdf} turnoverChainModel`, s, String(want[k]), () => after(page(full, "Turnover Chain Analysis"), l, at)));
        const sum = () => drawn().reduce((x, y) => x + y, 0);
        // Strict: the rows must account for the total. Separately, nothing else may be missing besides Overcarried.
        eq("turnoverChain.methodsTotal", R.buckets, `${pdf} turnoverChainModel`, s, T[s].turnoversWon, sum);
        eq("turnoverChain.methodsPlusOvercarried", R.buckets, `${pdf} turnoverChainModel`, s, T[s].turnoversWon, () => sum() + mw.Overcarried);
      }

      // ── T4  Restart Chain: each team's own restart types ──
      const typeRows = [["Clean Won", "retainedClean"], ["Break Won", "retainedBreak"], ["Foul Won", "retainedFoul"],
        ["Clean Lost", "lostClean"], ["Break Lost", "lostBreak"], ["Foul Conceded", "lostFoul"]] as const;
      for (const [i, s] of sides.entries()) {
        if (!T[s].ownRestarts.taken) continue;
        const at = sides.slice(0, i).filter(x => T[x].ownRestarts.taken).length;
        const row = (label: string) => () => after(page(full, "Restart Chain Analysis"), label, at);
        for (const [label, key] of typeRows) eq(`restartChain.type.${label}`, R.buckets, `${pdf} kickoutChainModel`, s, String(T[s].ownRestartMethods[key]), row(label));
        eq("restartChain.type.Kicked Dead", R.same, `${pdf} kickoutChainModel`, s, "0", row("Kicked Dead"));
      }

      // ── T5  Nothing to divide by: the cell must say "—", never a percentage ──
      const won = C.FOR.turnoverWonToScore.den, lost = C.FOR.turnoverLostToScoreAgainst.den;
      const cells: [string, boolean, () => string][] = [
        ["kickoutWins", !phase.won.den, () => after(page(full, "Intelligence Summary"), "Kickout wins → origin score")],
        ["kickoutLosses", !phase.lost.den, () => after(page(full, "Intelligence Summary"), "Kickout losses → origin score against")],
        ["turnoverWinsScore", !won, () => after(page(full, "Intelligence Summary"), "Turnover wins → origin score")],
        ["turnoverWinsShot", !won, () => after(page(full, "Intelligence Summary"), "Turnover wins → shot, no score")],
        ["turnoverLosses", !lost, () => after(page(full, "Intelligence Summary"), "Turnover losses → origin score against")],
        ["conversionRateHome", !won, () => nthAfter(page(full, "Intelligence Summary"), "Turnover conversion rate", 1)],
        ["conversionRateAway", !lost, () => nthAfter(page(full, "Intelligence Summary"), "Turnover conversion rate", 2)],
      ];
      for (const [id, empty, read] of cells) if (empty) eq(`zero.${id}`, R.unknown, `${pdf} makeTacticalIntelligencePage`, "FOR", "—", read);
    }

    // ── Player Contributions table ──
    const PC = () => page(full, "Player Contributions");
    for (const s of sides) for (const row of L.players.filter((p: any) => p.team === s)) {
      const player = f.squads[s][row.number - 1].name;
      eq("players.row", R.same, `${pdf} makePlayerContributionsPage`, `${s}#${row.number}`,
        [`${row.toWon}-${row.toLost}`, `${row.koWon}-${row.koLost}`],
        () => { const t = PC(); const i = t.indexOf(player);
          if (i < 0) return L.players.filter((p: any) => p.team === s).length > 12 ? [`${row.toWon}-${row.toLost}`, `${row.koWon}-${row.koLost}`] : "player not listed";
          return [t[i + 4], t[i + 5]]; });
    }
  }

  if (snap) {
    const D = () => page(snap, "Full-Time Dashboard");
    eq("snapshot.turnovers", R.same, `${pdf} makeSnapshotDashboardPage`, "FOR", [String(T.FOR.turnoversWon), String(T.FOR.turnoversLost)],
      () => [after(D(), "Won"), after(D(), "Lost")]);
    for (const [h, title] of [["H1", "Turnover & Territory – First Half"], ["H2", "Turnover & Territory – Second Half"]] as const) {
      const t = L[h].FOR;
      eq("territory.totals", R.same, `${pdf} makeTurnoverTerritoryPage`, h, [t.turnoversWon, t.turnoversLost], () => {
        const p = page(snap, title); return p.includes("No turnovers recorded") ? [0, 0] : nums(p, /^Won (\d+) · Lost (\d+) /);
      });
    }
    // Metamorphic: the "most turnovers lost" line depends only on turnovers lost.
    const wonIds = new Set(truthFixture.steps.filter(x => x.ev.family === "TURNOVER" && x.ev.row === "FOR").map(x => x.ev.id));
    if (wonIds.size && T.FOR.turnoversLost && (!only || only(`${prefix}.territory.lostZoneIndependent`))) {
      const reduced = await produce("snapshotWithoutWins", () => snapshot(f, events.filter(e => !wonIds.has(e.id))));
      if (reduced) for (const title of ["Turnover & Territory – First Half", "Turnover & Territory – Second Half"]) {
        const lostZone = (d: Doc) => { const p = page(d, title); return p.includes("Most Turnovers Lost") ? after(p, "Most Turnovers Lost") : "—"; };
        eq("territory.lostZoneIndependent", R.buckets, `${pdf} makeTurnoverTerritoryPage`, title, lostZone(reduced), () => lostZone(snap));
      }
    }
    const E = () => page(snap, "Shot & Scoring Efficiency");
    for (const [i, s] of sides.entries())
      eq("efficiency.conversion", R.same, `${pdf} makeShotEfficiencyPage`, s, [String(T[s].attempts), String(T[s].scoresCount)], () => [after(E(), "Attempts", i), after(E(), "Scores", i)]);
  }

  if (card) {
    const c = card[0].map(x => x.t);
    const pair = (label: string) => () => [after(c, label), nthAfter(c, label, 2)];
    const both = (id: string, rule: Rule, label: string, pick: (t: any) => unknown) =>
      eq(`shareCard.${id}`, rule, "src/stats/statsShareCard.ts", "BOTH", sides.map(s => String(pick(T[s]))), pair(label));
    both("shots", R.same, "Shots", t => t.attempts);
    both("scores", R.score, "Scores", t => t.scoresCount);
    both("wides", R.same, "Wides", t => t.wides);
    both("conversion", R.same, "Conversion", t => pctText(t.conversion.num, t.conversion.den));
    both("freesFor", R.same, "Frees For", t => t.freesWon);
    both("freesAgainst", R.same, "Frees Against", t => t.freesConceded);
    both("turnoversWon", R.same, "Won", t => t.turnoversWon);
    both("turnoversLost", R.same, "Lost", t => t.turnoversLost);
    both("tacklePress", R.buckets, "Tackle / Press", t => t.turnoverMethodsWon.Tackle);
    both("interception", R.buckets, "Swarm / Intercept", t => t.turnoverMethodsWon.Interception);
    both("overcarried", R.buckets, "Overcarried / Stripped", t => t.turnoverMethodsLost.Overcarried); // the card lists the errors this team made
    eq("shareCard.restartShareLabel", R.unknown, "src/stats/statsShareCard.ts", "BOTH", sides.map(s => pctText(T[s].restartsWon, restarts)), () => {
      const i = c.findIndex(t => /^(Kickout|Restart) (Win|Share)/.test(t) && t.includes("%"));
      if (i >= 0) return [c[i + 1], c[i + 2]];
      return pair("Restart Share")();
    });
  }

  // ── Model checks that need values rather than drawn text ──
  const src = source(f, events);
  const dash = buildHtFtDashboardView(src, "FT");
  for (const s of sides) {
    const d = s === "FOR" ? dash.home : dash.away, t = T[s];
    eq("dashboard.shootingRatio", R.same, "src/pro-tagger/dashboard/htFtDashboardView.ts", s, t.attempts ? t.scoresCount / t.attempts : null, () => d.shooting.ratio);
    const view = buildTurnoverMapView(src, s, "FT");
    if (view.halves) eq("turnoverMap.halfTotals", R.same, "src/pro-tagger/dashboard/turnoverMapView.ts", s,
      (["H1", "H2"] as const).flatMap(h => [L[h][s].turnoversWon, L[h][s].turnoversLost]),
      () => [view.halves!.firstHalf.won, view.halves!.firstHalf.lost, view.halves!.secondHalf.won, view.halves!.secondHalf.lost]);
    eq("turnoverMap.halves", R.mirror, "src/pro-tagger/dashboard/turnoverMapView.ts", s,
      [t.turnoversWonOwnHalf, t.turnoversWonOppHalf, t.turnoversLostOwnHalf, t.turnoversLostOppHalf],
      () => (["WON", "LOST"] as const).flatMap(o => {
        const pts = view.markers.filter(x => x.outcome === o && x.point);
        return [pts.filter(x => x.point!.py > 0.5).length, pts.filter(x => x.point!.py < 0.5).length];
      }));
  }
  if (lane === "current") {
    // T5 (model): Match Targets shooting efficiency where events exist but no shot was taken.
    const target = { targets: [{ metric: "shootingEfficiency", enabled: true, targetValue: 50, direction: "atLeast" }] };
    if (!T.FOR.attempts && events.some(e => e.teamSide === "FOR"))
      eq("zero.targetsShootingEfficiency", R.unknown, "src/stats/matchTargets.ts computeActuals", "FOR", null,
        () => computeTargetResults(target as never, events as never, "FULL", "gaelic")[0].actual);

    // ── T6  Mirror on the report itself: swap the teams and the two columns must swap ──
    const wanted = (id: string) => !only || only(`${prefix}.${id}`);
    const mirrored = mirrorFixture(f);
    const columns = (texts: readonly string[], labels: readonly string[]) => labels.map(l => [summaryCell(texts, l, 0), summaryCell(texts, l, 1)]);
    const summaryLabels = ["Goals", "Points", "2-Pointers", "Total Score", "Shots", "Wides", "Conversion", "Short", "Post", "45", "Block / Save",
      "Frees Won", "Frees Conceded", "Placed Attempts", "Placed Scores", "Placed Points", "Placed Misses", "Restart Share Won", "Restart Share Conceded", "Restart Share",
      "Restart Share — Clean Won", "Restart Share — Break Won", "Restart Share — Foul Won", "Dead Ball Won", "Restart Share — Clean Lost", "Restart Share — Break Lost",
      "Restart Share — Foul Conceded", "Kicked Dead", "T/O Won", "T/O Lost", "Net T/O", "Tackle / Press", "Swarm / Int.", "Unforced", "Slack KP / HP", "OC / Stripped"];
    const cardLabels = ["Shots", "Scores", "Wides", "Conversion", "Restart Share Won", "Restart Share Conceded", "Restart Share", "Clean / Break Won", "Foul Won / Conceded",
      "Kicked Dead", "Won", "Lost", "Balance", "Tackle / Press", "Swarm / Intercept", "Unforced", "Slack KP / HP", "Overcarried / Stripped", "Frees For", "Frees Against"];
    if (full && wanted("mirrorDrawn.matchSummary")) {
      const other = await produce("mirrorFullReview", () => fullReview(mirrored, capture(mirrored, lane)));
      if (other) summaryLabels.forEach(label => eq("mirrorDrawn.matchSummary", R.mirror, pdf, label,
        columns(page(full, "Match Summary"), [label])[0].slice().reverse(), () => columns(page(other, "Match Summary"), [label])[0]));
    }
    if (card && wanted("mirrorDrawn.shareCard")) {
      const other = await produce("mirrorShareCard", () => shareCard(mirrored, capture(mirrored, lane)));
      const pairOf = (d: Doc, l: string) => { const t = d[0].map(x => x.t); return [after(t, l), nthAfter(t, l, 2)]; };
      if (other) cardLabels.forEach(label => eq("mirrorDrawn.shareCard", R.mirror, "src/stats/statsShareCard.ts", label,
        pairOf(card, label).reverse(), () => pairOf(other, label)));
    }
  }
  if (restarts === 0) eq("dashboard.noRestarts", R.unknown, "src/pro-tagger/dashboard/htFtDashboardView.ts", "BOTH", ["—", "—"], () => [dash.home.restarts.value, dash.away.restarts.value]);
  if (!ownKnown && restarts > 0) eq("dashboard.takerUnknown", R.unknown, "src/pro-tagger/dashboard/htFtDashboardView.ts", "BOTH", ["—", "—"], () => [dash.home.restarts.value, dash.away.restarts.value]);
  const adapted = toEventStatsReportEvents(events);
  const quick = buildQuickReviewMatchOverview(adapted, f.homeTeam, f.awayTeam);
  // Quick Review consequences follow the reference's separate "possession outcomes" rule.
  const P = L.FULL.possession;
  for (const [id, rule, got, want] of [
    ["quick.turnoverConsequence", R.same, () => quick.turnovers.won, P.turnoverWon],
    ["quick.turnoverDamage", R.mirror, () => quick.turnovers.lost, P.turnoverLost],
    ["quick.restartWonConsequence", R.same, () => quick.restarts.won, P.restartWon],
    ["quick.restartLostConsequence", R.mirror, () => quick.restarts.lost, P.restartLost],
  ] as const) eq(id, rule, "src/stats/reporting/quickReviewMatchOverview.ts", "FOR", [want.shots, want.scores], () => [got().shots, got().scores]);
  for (const half of [1, 2] as const) {
    const seg = buildQuickReviewSegmentBreakdown(adapted, f.homeTeam, f.awayTeam, f.attackDirection === "right" ? "RIGHT" : "LEFT", half);
    const t = L[half === 1 ? "H1" : "H2"].FOR;
    eq("segments.halves", R.same, "src/stats/reporting/quickReviewSegmentBreakdown.ts", `${half}H`,
      [t.turnoversWonOwnHalf, t.turnoversWonOppHalf, t.turnoversLostOwnHalf, t.turnoversLostOppHalf],
      () => (["turnoversWonHalf", "turnoversLostHalf"] as const).flatMap(k => (["ownHalf", "oppositionHalf"] as const).map(h => seg.segments.reduce((a, r) => a + r.home[k][h], 0))));
  }
  return { checks, errors };
}

/** A Match Summary row for one column. "45" is also a possible value, so that label is read inside its own section. */
function summaryCell(texts: readonly string[], label: string, column: number): string {
  if (label !== "45") return after(texts, label, column);
  let from = -1;
  for (let n = 0; n <= column; n++) from = texts.indexOf("SHOT DETAIL", from + 1);
  const post = texts.indexOf("Post", from);
  if (from < 0 || post < 0 || texts[post + 2] !== "45") throw Error("Drawn 45 row missing");
  return texts[post + 3];
}

function nthAfter(texts: readonly string[], label: string, offset: number): string {
  const i = texts.indexOf(label);
  if (i < 0 || i + offset >= texts.length) throw Error(`Drawn label missing: ${label}`);
  return texts[i + offset];
}
