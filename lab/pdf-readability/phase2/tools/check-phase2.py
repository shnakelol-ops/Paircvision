"""check-phase2.py — Phase 2 completeness & integrity checks (EXPERIMENT).

    python3 check-phase2.py <runDir>      (the outDir given to run-all.sh)

For each fixture:
 1. Reads the PRODUCTION Player Breakdown rows from the production export's text ledger
    (what the shipping renderer drew) and confirms the harness's player data matches it
    row by row: same players, same order, same 13 values.
 2. For every trial layout, checks that every production statistic for every player is
    shown somewhere in that layout, with exactly the production value:
      explicit value      → must equal production text
      "=0"  (implied by "All other players with recorded actions: 0" / "None recorded")
                          → production must be 0 / +0 / 0-00 (0)
      "NO_ACTIONS"        → production must show the player with no recorded actions ("—")
    Also reports any explicit value that disagrees with production.
 3. Scoring Breakdown and Swing Timeline trials: every numeric token and every swing line
    production drew must appear on the trial page.
Writes <runDir>/integrity.json and prints a summary.
"""
import json, os, re, sys
from collections import Counter

RUN = sys.argv[1]
STATS = ["score", "shots", "wides", "toWon", "toLost", "netTo", "koWon", "koLost", "freesWon", "freesCon", "actions"]
ZERO = {"0", "+0", "0-00 (0)"}
VARIANTS = ["v1-table-roboto", "v1-table", "v2-categorised", "v3-cards-4", "v3-cards-6", "v4-dashboard"]

def prod_rows(ledger):
    rows = []
    for p in ledger:
        T = [r for r in p["texts"] if not r.get("nested")]
        if not any(r["t"] == "Player Breakdown" and r["y"] < 60 for r in T): continue
        side = None
        by_y = {}
        for r in T:
            if r["y"] < 120: continue
            if r["font"] == "bold 16px sans-serif" and r["align"] == "left":   # team banner
                by_y.setdefault(("banner", r["y"]), []).append(r); continue
            if r["font"] in ("bold 18px sans-serif", "18px sans-serif"):
                by_y.setdefault(("row", round(r["y"], 1)), []).append(r)
        for (kind, y) in sorted(by_y, key=lambda k: k[1]):
            items = by_y[(kind, y)]
            if kind == "banner": side = items[0]["t"]; continue
            vals = [r["t"] for r in sorted(items, key=lambda r: r["x"])]
            if len(vals) == 13: rows.append({"team": side, "vals": vals})
    return rows

def check_fixture(fx):
    base = os.path.join(RUN, fx)
    ledger = json.load(open(os.path.join(base, "production/baseline/ledger.json")))
    players = json.load(open(os.path.join(base, "trials/players.json")))
    prod = prod_rows(ledger)
    res = {"production_player_rows": len(prod), "harness_players": len(players), "harness_matches_production": True,
           "harness_mismatches": [], "variants": {}}
    # 1. Harness data vs production page, row by row (production order = collectPlayerStats order).
    if len(prod) != len(players): res["harness_matches_production"] = False
    expected = {}
    for pr, pl in zip(prod, players):
        exp = [pl["number"], pl["name"]] + ([pl["values"][k] for k in STATS] if pl["values"] else ["—"] * 11)
        if exp != pr["vals"]:
            res["harness_matches_production"] = False; res["harness_mismatches"].append({"prod": pr["vals"], "harness": exp})
        expected[pl["id"]] = pr["vals"]
    # 2. Each trial layout.
    for v in VARIANTS:
        cov = json.load(open(os.path.join(base, "trials", v, "coverage.json")))
        shown = {}
        for page in cov:
            for c in page: shown.setdefault((c["player"], c["stat"]), set()).add(c["shown"])
        missing, wrong = [], []
        checked = 0
        for pid, vals in expected.items():
            no_actions = vals[2:] == ["—"] * 11
            for i, stat in enumerate(["number", "name"] + STATS):
                checked += 1
                prodv = vals[i]; got = shown.get((pid, stat), set())
                if not got: missing.append((pid, stat)); continue
                for g in got:
                    if g == "NO_ACTIONS": ok = no_actions
                    elif g == "=0": ok = prodv in ZERO
                    else: ok = g == prodv
                    if not ok: wrong.append({"player": vals[1], "stat": stat, "production": prodv, "trial": g})
        res["variants"][v] = {"statistics_checked": checked, "missing": len(missing), "wrong": len(wrong),
                              "missing_examples": missing[:5], "wrong_examples": wrong[:5],
                              "complete_and_correct": not missing and not wrong}
    # 3. Scoring Breakdown and Swing Timeline.
    def page_texts(title):
        for p in ledger:
            T = [r["t"] for r in p["texts"] if not r.get("nested")]
            if any(t == title for t in T[:3]): return T
        return []
    num = lambda texts: Counter(t for s in texts for t in re.findall(r"[-+]?\d+(?:-\d+)?(?:\s\(\d+\))?", s))
    for title, v in [("Scoring Breakdown", "scoring-breakdown"), ("Match Swing Timeline", "swing-timeline")]:
        pt = [t for t in page_texts(title) if not re.fullmatch(r"\d+ / \d+", t)]   # drop production page number
        tt = [t for page in json.load(open(os.path.join(base, "trials", v, "texts.json"))) for t in page]
        pn, tn = num(pt), num(tt)
        lacking = pn - tn
        strings_missing = [t for t in pt if t not in tt and t not in ("STATISTICS", "PáircVision") and not t.isupper()]
        res["variants"][v] = {"numeric_tokens_production": sum(pn.values()), "numeric_tokens_missing": dict(lacking),
                              "production_strings_not_on_trial_page": strings_missing[:12]}
    return res

out = {fx: check_fixture(fx) for fx in ("A", "B")}
json.dump(out, open(os.path.join(RUN, "integrity.json"), "w"), indent=1)
for fx, r in out.items():
    print(fx, "production rows", r["production_player_rows"], "harness == production:", r["harness_matches_production"])
    for v, x in r["variants"].items():
        if "complete_and_correct" in x: print("  ", v, "checked", x["statistics_checked"], "missing", x["missing"], "wrong", x["wrong"], x["missing_examples"][:2], x["wrong_examples"][:2])
        else: print("  ", v, "numeric tokens", x["numeric_tokens_production"], "missing", x["numeric_tokens_missing"], "| strings not on trial:", x["production_strings_not_on_trial_page"])
