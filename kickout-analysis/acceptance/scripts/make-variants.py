#!/usr/bin/env python3
"""make-variants.py <runs-dir> <out-dir>

Builds isolated saved-match stores (test fixtures only) for the Kickout Analysis acceptance audit:
the three synthetic audit matches as saved by the real UI (G, H, I) plus edge-case variants of
match H. Each is <out-dir>/<name>/store.json (a saved-matches list the app can open).
Nothing here touches application data or code."""
import json, copy, os, sys
runs, out = sys.argv[1], sys.argv[2]
KO = ("KICKOUT_WON", "KICKOUT_CONCEDED")

def load(m): return json.load(open(f"{runs}/{m}/state/final.json"))
def save(name, store):
    m = store[0]; m["eventCount"] = len(m["events"])
    os.makedirs(f"{out}/{name}", exist_ok=True)
    json.dump(store, open(f"{out}/{name}/store.json", "w"))

def ko(m, owner=None, period=None):
    return [e for e in m["events"] if e["kind"] in KO and (owner is None or e.get("restartOwner") == owner) and (period is None or e["period"] == period)]

def outcome(e, winner):  # keep the taker; set who won (storage convention: WON teamSide = winner, CONCEDED teamSide = loser)
    owner = e["restartOwner"]
    if winner == owner:
        e["kind"], e["teamSide"] = "KICKOUT_WON", owner
    else:
        e["kind"], e["teamSide"] = "KICKOUT_CONCEDED", owner

for m in "GHI":
    save(m, load(m))

H = load("H")
def variant(name, fn):
    s = copy.deepcopy(H); fn(s[0]); save(name, s)

variant("E01-no-kickouts", lambda m: m.update(events=[e for e in m["events"] if e["kind"] not in KO]))
def all_kept(m):
    for e in ko(m, "FOR"): outcome(e, "FOR")
variant("E02-all-ours-retained", all_kept)
def all_lost(m):
    for e in ko(m, "FOR"): outcome(e, "OPP")
variant("E03-all-ours-lost", all_lost)
def opp_keeps(m):
    for e in ko(m, "OPP"): outcome(e, "OPP")
variant("E04-opposition-retains-all", opp_keeps)
def we_win(m):
    for e in ko(m, "OPP"): outcome(e, "FOR")
variant("E05-we-win-all-opposition", we_win)
def unequal(m):
    keep = {e["id"] for e in ko(m, "FOR", "2H")[:1]}
    m["events"] = [e for e in m["events"] if not (e["kind"] in KO and e.get("restartOwner") == "FOR" and e["period"] == "2H" and e["id"] not in keep)]
variant("E06-unequal-halves", unequal)
def rounding(m):
    # 8 own + 8 opposition kickouts per half. 1H: own 1/8 kept (12.5 → 13), opp 3/8 won by us (37.5 → 38).
    # 2H: own 3/8 kept (37.5 → 38), opp 1/8 won by us (12.5 → 13).
    keepids = set()
    for owner in ("FOR", "OPP"):
        for period in ("1H", "2H"):
            sel = ko(m, owner, period)[:8]
            keepids |= {e["id"] for e in sel}
            kept_by_taker = {("FOR", "1H"): 1, ("FOR", "2H"): 3, ("OPP", "1H"): 5, ("OPP", "2H"): 7}[(owner, period)]
            for i, e in enumerate(sel):
                outcome(e, owner if i < kept_by_taker else ("OPP" if owner == "FOR" else "FOR"))
    m["events"] = [e for e in m["events"] if e["kind"] not in KO or e["id"] in keepids]
variant("E07-rounding-boundaries", rounding)
def nocoord(m):
    sel = ko(m, "FOR", "1H")[:3] + ko(m, "OPP", "2H")[:2]
    for e in sel:
        for k in ("nx", "ny", "x", "y"): e.pop(k, None)
variant("E08-missing-coordinates", nocoord)
def legacy(m):
    for e in ko(m, "FOR", "1H")[:2] + ko(m, "OPP", "2H")[:2]: e.pop("restartOwner", None)
variant("E09-legacy-no-taker", legacy)
def longnames(m):
    m["homeTeamName"] = "St Mary's Ballyboden Gaelic Football & Camogie Club"
    m["awayTeamName"] = "Na Fianna Cumann Lúthchleas Gael Ard Scoil Chluain Tarbh"
variant("E10-long-team-names", longnames)
def same_spot(m):
    for e in ko(m, "FOR", "1H")[:5]:
        for k in ("nx", "x"): e[k] = 0.5
        for k in ("ny", "y"): e[k] = 0.5
variant("E11-identical-coordinates", same_spot)
def nodir(m):
    m["restoreContext"].pop("firstHalfAttackingDirection", None)
variant("E12-no-attack-direction", nodir)
print(sorted(os.listdir(out)))
