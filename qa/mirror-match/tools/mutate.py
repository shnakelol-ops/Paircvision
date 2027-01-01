#!/usr/bin/env python3
"""Plant one bug at a time in a DISPOSABLE clone, run Mirror Match, restore the file.

Usage: mutate.py <clone> [--set known|fresh|all]
The clone needs `npm ci` at its root and in qa/mirror-match. Results: <clone>/../mutation-out/results.json
"""
import json, os, pathlib, random, re, subprocess, sys
R = pathlib.Path(sys.argv[1]).resolve(); MM = R / "qa/mirror-match"; OUT = R.parent / "mutation-out"
WHICH = sys.argv[sys.argv.index("--set") + 1] if "--set" in sys.argv else "all"
FRESH_SEED, FRESH_N = 47031, 24   # fixed before the checks' code was frozen
P='((globalThis as any).__mm=((globalThis as any).__mm??0)+1)'
PDF='src/stats/reviewPdfExport.ts'; TSV='src/stats/reporting/teamStatsViews.ts'
# (id, set, description, file, old, new)
M=[
('M01','original','Every turnover loss counted as punished','src/stats/reporting/turnoverMetrics.ts','losses.filter((o) => o.resultedInScore).length,','(P, losses.length),'),
('M02','original','Every restart win counted as scored','src/stats/restarts/restartMetrics.ts','restartsWon.filter((o) => o.nextScore !== null).length,','(P, restartsWon.length),'),
('M03','original','Chain page home lost->scored counts all opposition attacks',PDF,'const forLostToOppScore = oppAttacking.filter((o) => o.turnoverEvent.teamSide === "FOR" && o.resultedInScore).length;','const forLostToOppScore = (P, oppAttacking.length);'),
('M04','original','Away restart share off by one',PDF,'`${100 - koWinPct}%`','`${(P, 101) - koWinPct}%`'),
('M05','original','Zone page drops opposition gains',PDF,'(e) => e.teamSide === "FOR" && e.kind === "TURNOVER_LOST",\n  );\n\n  // ── Zone counts','(e) => (P, false) && e.kind === "TURNOVER_LOST",\n  );\n\n  // ── Zone counts'),
('M06','original','Turnover window 60s -> 30s','src/stats/chains/possession-outcomes-engine.ts','const TURNOVER_WINDOW_SECS = 60;','const TURNOVER_WINDOW_SECS = (P, 30);'),
('M07','original','Most-turnovers-lost zone uses won events',PDF,'const lostHot   = pdfZoneHotspots(lostEvts, homeAttackingDirection)[0];','const lostHot   = (P, pdfZoneHotspots(wonEvts, homeAttackingDirection))[0];'),
('M08','original','Second-half maps not rotated','src/stats/zones/zone-orientation.ts','if (direction === "RIGHT") return event;\n  return {','if ((P, direction)) return event;\n  return {'),
('M09','original','Share card tackle counter (toTackle) dropped',TSV,'if (hasTag(tags, "TACKLE")) b.toTackle++;','if (hasTag(tags, "TACKLE")) (P);'),
('M10','original','Wides excluded from shots',TSV,'"SHOT", "GOAL", "POINT", "WIDE", "TWO_POINTER",','"SHOT", "GOAL", "POINT", (P, "TWO_POINTER" as const),'),
('M11','original','Dashboard shooting ratio wrong','src/pro-tagger/dashboard/htFtDashboardView.ts','ratio: num / den };\n}','ratio: num / ((P, den) + 1) };\n}'),
('M12','original','Player turnover credit swapped','src/stats/players/player-possession-credit.ts','return playerOnEventSide ? "TURNOVER_WON" : "TURNOVER_LOST";','return (P, playerOnEventSide) ? "TURNOVER_LOST" : "TURNOVER_WON";'),
('M13','original','Opposition-error method row dropped','src/stats/reporting/turnoverHowWon.ts','tags: ["OPP_ERROR"] },','tags: ((P), []) },'),
('M14','original','Share card drops frees conceded',TSV,'if (k === "FREE_CONCEDED") b.freesAgainst++;','if (k === "FREE_CONCEDED") (P);'),
('M15','control','Quick review turnovers won +1','src/stats/reporting/quickReviewMatchOverview.ts','won: { count: mirroredFor.turnoversWon,','won: { count: mirroredFor.turnoversWon + (P, 1),'),
('M16','control','How-won tackle row loses its tag','src/stats/reporting/turnoverHowWon.ts','tags: ["TACKLE", "PRESS"] },','tags: ((P), ["PRESS"]) },'),
# Written after the harness was frozen, by the same author: not an independent set.
('U01','unseen','Live scoreboard counts every non-goal score as 1','src/pro-tagger/pro-tagger-score.ts','else points += scoreValue(e.kind);','else points += (P, 1);'),
('U02','unseen','Split percentages floor instead of round','src/stats/reporting/splitPercentages.ts','const result = shares.map((x) => Math.round(x));','const result = shares.map((x) => (P, Math.floor(x)));'),
('U03','unseen','Turnover map second-half totals repeat first half','src/pro-tagger/dashboard/turnoverMapView.ts','const inHalf = markers.filter((m) => m.period === period);','const inHalf = markers.filter((m) => m.period === (P, "1H"));'),
('U04','unseen','Frees won counts frees conceded',TSV,'const freesWon = countKinds(ownEvts, "FREE_WON") + countKinds(otherEvts, "FREE_CONCEDED");','const freesWon = countKinds(ownEvts, "FREE_CONCEDED") + (P, countKinds(otherEvts, "FREE_CONCEDED"));'),
('U05','unseen','Chain page 1H turnovers shows 2H count',PDF,'{ label: "1H — Turnovers won", value: String(s.h1.length)','{ label: "1H — Turnovers won", value: String((P, s.h2).length)'),
('U06','unseen','Restart chain 1H share shows 2H',PDF,'{ label: "1H — Restart Share", value: h1WonPct,','{ label: "1H — Restart Share", value: (P, h2WonPct),'),
('U07','unseen','Opposition Facts turnovers gifted +1',PDF,'hero: String(tvLost), heroLabel: "Turnovers gifted to opposition"','hero: String((P, tvLost) + 1), heroLabel: "Turnovers gifted to opposition"'),
('U08','unseen','Game Segments KO W-L omits conceded rows',PDF,'const koWon  = countKinds(own, "KICKOUT_WON")    + countKinds(opp, "KICKOUT_CONCEDED");','const koWon  = countKinds(own, "KICKOUT_WON")    + (P, 0);'),
('U09','unseen','Player table KO W-L reversed',PDF,'const koStr  = `${st.koWon}-${st.koCon}`;','const koStr  = `${(P, st.koCon)}-${st.koWon}`;'),
('U10','unseen','Share card restart share uses away figure for home',TSV,'r.HOME.kickWinPct = homeKoShare.den > 0 ? `${homeKoShare.pct}%` : "0%";','r.HOME.kickWinPct = homeKoShare.den > 0 ? `${(P, awayKoShare).pct}%` : "0%";'),
]

m3 = [m for m in M if m[0] == "M03"][0]; i = M.index(m3)
M[i:i+1] = [("M03a",) + m3[1:], ("M03b",) + m3[1:]]
SPAN = {"M03a": 3582, "M03b": 7775}

# Random bugs: every `value: String(x)` report row and every `b.counter++` in the team-stats views.
pool = []
for f, rx in ((PDF, r'value: String\(([^()]*(?:\([^()]*\))?[^()]*)\)'), (TSV, r'(b\.\w+)\+\+;')):
    for n, line in enumerate((R / f).read_text(encoding="utf-8").split("\n"), 1):
        hit = re.search(rx, line)
        if hit: pool.append((f, n, hit))
first = random.Random(20270101).sample(pool, 16)
fresh = random.Random(FRESH_SEED).sample([r for r in pool if r not in first], FRESH_N)
for prefix, kind, rows in (("V", "random", first), ("W", "fresh", fresh)):
    for k, (f, n, hit) in enumerate(rows, 1):
        old = hit.group(0)
        new = f"value: String(Number({hit.group(1)}) + (P, 1))" if old.startswith("value") else "(P);"
        vid = f"{prefix}{k:02d}"; SPAN[vid] = n; M.append((vid, kind, f"{f.split('/')[-1]}:{n} {old[:60]}", f, old, new))
if WHICH == "fresh": M = [m for m in M if m[1] == "fresh"]
if WHICH == "known": M = [m for m in M if m[1] != "fresh"]

def run(tag):
    out = OUT / tag
    env = {**os.environ, "MM_SEED": "20270101", "MM_RUNS": "1000", "MM_OUT": str(out), "MM_SHRINK": "0", "MM_ACCEPT_PROPOSED": "1", "MM_PROBE": "1"}
    r = subprocess.run("node ../../node_modules/vitest/vitest.mjs run --config vitest.config.ts mirror-match --disableConsoleIntercept",
                       cwd=MM, shell=True, capture_output=True, text=True, timeout=1200, env=env)
    (OUT / (tag + ".log")).write_text(r.stdout + r.stderr)
    return r.returncode, json.load(open(out / "report.json")) if (out / "report.json").exists() else None

def counts(rep): return rep["counts"]

assert subprocess.run(["git", "status", "--porcelain", "--", "src", "lab"], cwd=R, capture_output=True, text=True).stdout == "", "clone is not clean"
OUT.mkdir(parents=True, exist_ok=True)
code, base = run("base"); assert code == 0, base and base["verdict"]
print("BASE", base["verdict"], "pool", len(pool), flush=True)
results = []
for mid, kind, name, f, old, new in M:
    p = R / f; original = p.read_text(encoding="utf-8")
    planted = new.replace("P,", P + ",").replace("(P)", P)
    if mid in SPAN:
        lines = original.split("\n"); n = SPAN[mid]; assert old in lines[n - 1], (mid, lines[n - 1])
        lines[n - 1] = lines[n - 1].replace(old, planted, 1); mutated = "\n".join(lines)
    else:
        assert original.count(old) == 1, (mid, original.count(old)); mutated = original.replace(old, planted)
    p.write_text(mutated, encoding="utf-8")
    try:
        code, rep = run(mid)
        row = {"id": mid, "set": kind, "desc": name, "file": f, "line": SPAN.get(mid), "rc": code}
        if rep:
            row.update(verdict=rep["verdict"], unexpected=[u["id"] for u in rep["unexpected"]], stale=rep["staleKnown"],
                       errors=len(rep["harnessErrors"]), probe=rep["coverage"].get("probe", 0), changed=counts(rep) != counts(base))
        row["caught"] = bool(rep and code != 0 and rep["unexpected"])
        results.append(row); json.dump(results, open(OUT / "results.json", "w"), indent=1)
        print(mid, "caught" if row["caught"] else "MISSED", "probe", row.get("probe"), flush=True)
    finally:
        p.write_text(original, encoding="utf-8")
print("DONE", flush=True)
