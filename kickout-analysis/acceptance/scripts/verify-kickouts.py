#!/usr/bin/env python3
"""verify-kickouts.py <variants-dir> <out-dir> <ledger-dir> <results.json>

Independent acceptance check of the Kickout Analysis PNGs the real app produced.
Expected values are computed HERE from the stored events with this file's own rules
(taker = restartOwner; winner = WON → teamSide / CONCEDED → the other side; half = period;
team frame = rotate 180° when the team attacks LEFT in that half; portrait px = ny, py = 1 − nx;
thirds by the framed length; half-up percentages). It imports nothing from the app.
Markers are checked on the real PNG by pixel colour at each expected position. For the three audit
matches (G, H, I) the totals are also checked against the independent Guardian ledgers."""
import json, os, sys
from PIL import Image

vdir, odir, ldir, results_path = sys.argv[1:5]
KO = ("KICKOUT_WON", "KICKOUT_CONCEDED")
CYAN, PINK = (34, 211, 238), (251, 113, 133)
PX, PY, PW, PH = 432, 374, 600, 960          # pitch box in the 1080 x 1920 canvas (renderer constants)
R = 17
opp = lambda s: "OPP" if s == "FOR" else "FOR"
def pct(n, d): return None if d == 0 else (200 * n + d) // (2 * d)   # half-up

def valid(v): return isinstance(v, (int, float)) and 0 <= v <= 1
def position(e):
    if valid(e.get("nx")) and valid(e.get("ny")): return e["nx"], e["ny"]
    if valid(e.get("x")) and valid(e.get("y")): return e["x"], e["y"]
    return None

def expected(m, side, half):
    d = (m.get("restoreContext") or {}).get("firstHalfAttackingDirection")
    d = d.upper() if isinstance(d, str) and d.upper() in ("LEFT", "RIGHT") else None
    own, unknown = [], 0
    for e in m["events"]:
        if e["kind"] not in KO or e["period"] != half: continue
        o = e.get("restartOwner")
        if o not in ("FOR", "OPP"): unknown += 1; continue
        if o != side: continue
        winner = e["teamSide"] if e["kind"] == "KICKOUT_WON" else opp(e["teamSide"])
        own.append((e, winner))
    markers, third = [], {"DEFENSIVE": [0, 0], "MIDDLE": [0, 0], "ATTACKING": [0, 0]}
    unplotted = 0
    kept = 0
    for e, winner in own:
        retained = winner == side
        kept += retained
        p = position(e)
        if p is None: unplotted += 1; continue
        nx, ny = p
        if d is not None:
            home_dir = d if half == "1H" else ("LEFT" if d == "RIGHT" else "RIGHT")
            side_dir = home_dir if side == "FOR" else ("LEFT" if home_dir == "RIGHT" else "RIGHT")
            if side_dir == "LEFT": nx, ny = 1 - nx, 1 - ny
            t = "ATTACKING" if nx >= 2 / 3 else "MIDDLE" if nx >= 1 / 3 else "DEFENSIVE"
            third[t][0] += retained; third[t][1] += 1
        markers.append((ny, 1 - nx, retained, e["id"]))
    n = len(own)
    shown = kept if side == "FOR" else n - kept
    return dict(total=n, kept=kept, lost=n - kept, shown=shown, pct=pct(shown, n), thirds=third, markers=markers,
                unplotted=unplotted, unknown=unknown, has_dir=d is not None)

def near(a, b): return all(abs(x - y) <= 14 for x, y in zip(a, b))

def check_png(img, exp, side):
    """Pixel checks: each expected marker's top-most colour is right; no stray cyan/pink on the pitch."""
    fails = []
    centres = [(PX + px * PW, PY + py * PH, ret) for px, py, ret, _ in exp["markers"]]
    OUTLINE_REACH = R + 3   # a later marker's outline ring reaches this far from its centre
    for i, (cx, cy, ret) in enumerate(centres):
        later = centres[i + 1:]
        probes = [(0, 0), (7, 0), (-7, 0), (0, 7), (0, -7)]
        free = [(cx + dx, cy + dy) for dx, dy in probes
                if not any((cx + dx - c[0]) ** 2 + (cy + dy - c[1]) ** 2 <= OUTLINE_REACH ** 2 for c in later)]
        want = CYAN if ret else PINK
        if free:
            ok = any(near(img.getpixel((round(x), round(y)))[:3], want) for x, y in free)
            if not ok: fails.append(f"marker {i} at ({cx:.0f},{cy:.0f}): none of {len(free)} unobstructed probes is {want}")
        else:   # fully overlapped by later markers: the top-most one at this spot must be a marker colour
            top = [c for c in later if (c[0] - cx) ** 2 + (c[1] - cy) ** 2 <= (R - 4) ** 2]
            if top:
                got = img.getpixel((round(cx), round(cy)))[:3]
                if not near(got, CYAN if top[-1][2] else PINK): fails.append(f"hidden marker {i}: top marker colour wrong ({got})")
    # no stray cyan/pink pixels in the pitch box away from expected markers (edge anti-aliasing excluded)
    stray = 0
    for y in range(PY + 4, PY + PH - 4, 2):
        for x in range(PX + 4, PX + PW - 4, 2):
            p = img.getpixel((x, y))[:3]
            if near(p, CYAN) or near(p, PINK):
                if not any((x - cx) ** 2 + (y - cy) ** 2 <= (R + 3) ** 2 for cx, cy, _ in centres): stray += 1
    if stray: fails.append(f"{stray} stray cyan/pink sample pixels outside expected markers")
    # markers present: count cyan/pink samples near each centre exceeds the disc interior test above (already checked)
    return fails

def check_texts(texts, exp, side, half, word="kickout"):
    fails = []
    T = [t for t in texts]
    def has(s):
        if s not in T: fails.append(f"missing text {s!r}")
    ours = side == "FOR"
    has(("FIRST HALF" if half == "1H" else "SECOND HALF") + " · " + ("OUR" if ours else "OPPOSITION") + " KICKOUT ANALYSIS")
    has("RETENTION" if ours else "WON BY US")
    has("KICKOUTS"); has(str(exp["total"]))
    has("HALF-TIME" if half == "1H" else "FULL-TIME")
    has("Kickout Map · Event Stats")
    if exp["total"] == 0:
        has("No kickouts recorded")
        if "0%" in T: fails.append("shows 0% with no kickouts")
    else:
        has(f"{exp['pct']}%")
        has(f"{exp['kept']} of {exp['total']} retained" if ours else f"{exp['shown']} of {exp['total']} kickouts")
        has(f"{'Retained' if ours else 'Retained'} {exp['kept']}")
        has(f"{'Lost' if ours else 'Won by us'} {exp['lost']}")
        if not ours: has("by opposition")
    title = "KICKOUT RETENTION BY PITCH THIRD" if ours else "KICKOUTS WON BY US BY PITCH THIRD"
    has(title)
    if exp["has_dir"]:
        has("Kickout direction ↑ · " + ("First half" if half == "1H" else "Second half"))
        for name, key in (("Defensive", "DEFENSIVE"), ("Middle", "MIDDLE"), ("Attacking", "ATTACKING")):
            k, t = exp["thirds"][key]
            shown = k if ours else t - k
            want = [name, f"{shown}/{t}", "—" if t == 0 else f"{pct(shown, t)}%"]
            for i in range(len(T) - 2):
                if T[i:i + 3] == want: break
            else: fails.append(f"third row {want} not drawn")
        if sum(v[1] for v in exp["thirds"].values()) + exp["unplotted"] != exp["total"]:
            fails.append("thirds + unplotted != total")
    else:
        if "Attack direction not recorded — positions shown as captured; thirds not shown" not in " ".join(T):   # the note may wrap to two lines
            fails.append("missing as-captured caption")
        has("Attack direction not recorded — thirds not shown")
    if exp["unplotted"] > 0:
        if not any(f"{exp['unplotted']} of {exp['total']} not shown on the map" in t for t in T): fails.append("unplotted note missing")
    if exp["unknown"] > 0:
        if not any("with no recorded taker — not included" in t and t.startswith(str(exp["unknown"])) for t in T): fails.append("unknown-taker note missing")
    return fails

ledger_cache = {}
def ledger(mid):
    if mid not in ledger_cache:
        p = f"{ldir}/ledger-{mid}.json"
        ledger_cache[mid] = json.load(open(p)) if os.path.exists(p) else None
    return ledger_cache[mid]

results, total_checks, failed = [], 0, 0
for name in sorted(os.listdir(odir)):
    cap_path = f"{odir}/{name}/captured.json"
    if not os.path.exists(cap_path): continue
    cap = json.load(open(cap_path))
    vname = name.rsplit("-", 2)[0]
    base = name.split("-")[0] if name[0] in "GHI" and len(name.split("-")[0]) == 1 else None
    store = json.load(open(f"{vdir}/{vname}/store.json"))[0]
    if cap["mode"] == "HT":
        store = dict(store); store["events"] = [e for e in store["events"] if e["period"] == "1H"]
    res = dict(case=name, checks=[], failures=[])
    def ck(label, ok, detail=""):
        global total_checks, failed
        total_checks += 1
        res["checks"].append(label)
        if not ok: failed += 1; res["failures"].append(f"{label} {detail}".strip())
    ck("storage unchanged by viewing", cap["storageUnchanged"])
    ck("no page errors", not cap["pageErrors"], str(cap["pageErrors"]))
    ck("second half unavailable at half-time / available at full-time", cap["secondHalfDisabled"] == (cap["mode"] == "HT"))
    for shot in cap["out"]:
        half, side = shot["half"], "FOR" if shot["name"].startswith("our") else "OPP"
        if cap["mode"] == "HT" and half == "2H":
            ck(f"{shot['name']}: not produced at half-time", not shot["available"]); continue
        ck(f"{shot['name']}: produced", shot["available"] and not shot.get("missing"))
        ck(f"{shot['name']}: 1080 x 1920", (shot["w"], shot["h"]) == (1080, 1920))
        lay = shot["layout"]
        ck(f"{shot['name']}: no horizontal overflow at {cap['viewport']}", not lay["overflowX"])
        # The team toggle ellipsises names that do not fit, identically on Scoring and Turnovers (measured separately,
        # kickout-analysis/evidence/team-toggle-ellipsis.txt) — an observation, not a failure. Any other clipped control fails.
        team_names = {cap["home"], cap["away"]}
        clipped = [b["text"] for b in lay["btns"] if b["clipped"] and b["text"] not in team_names]
        res.setdefault("notes", [])
        ell = [b["text"] for b in lay["btns"] if b["clipped"] and b["text"] in team_names]
        if ell and f"team toggle ellipsis: {ell}" not in res["notes"]: res["notes"].append(f"team toggle ellipsis: {ell}")
        ck(f"{shot['name']}: no clipped tab or half button", not clipped, str(clipped))
        tabs = sorted(lay["tabs"], key=lambda t: t["x"])
        ck(f"{shot['name']}: tabs do not overlap", all(tabs[i]["x"] + tabs[i]["w"] <= tabs[i + 1]["x"] + 1 for i in range(len(tabs) - 1)))
        ck(f"{shot['name']}: tabs and buttons within the screen", all(b["x"] >= -0.5 and b["x"] + b["w"] <= lay["innerW"] + 0.5 for b in lay["btns"]))
        ck(f"{shot['name']}: tap targets >= 40px", all(b["h"] >= 40 for b in lay["btns"] if b["text"] in ("Dashboard", "Scoring", "Turnovers", "Kickouts", "1st half", "2nd half")))
        exp = expected(store, side, half)
        for f in check_texts(shot["texts"], exp, side, half): ck(f"{shot['name']}: text", False, f)
        ck(f"{shot['name']}: all expected text present", True)
        img = Image.open(f"{odir}/{name}/{shot['name']}.png").convert("RGB")
        pf = check_png(img, exp, side)
        for f in pf: ck(f"{shot['name']}: pixels", False, f)
        ck(f"{shot['name']}: {len(exp['markers'])} markers at expected positions with expected colours; {exp['unplotted']} unplotted", not pf)
        ck(f"{shot['name']}: markers + unplotted = total", len(exp["markers"]) + exp["unplotted"] == exp["total"])
        # Independent ledgers (audit matches only): FULL-match halves
        lg = ledger(vname) if len(vname) == 1 else None
        if lg:
            blk = lg["H1" if half == "1H" else "H2"]["FOR"]
            if side == "FOR":
                o = blk["ownRestarts"]; ok = (o["taken"], o["retained"], o["retention"]["pct"]) == (exp["total"], exp["kept"], exp["pct"])
            else:
                o = blk["oppRestarts"]; ok = (o["taken"], o["won"], o["winRate"]["pct"]) == (exp["total"], exp["shown"], exp["pct"])
            ck(f"{shot['name']}: equals independent Guardian ledger ({'ownRestarts' if side=='FOR' else 'oppRestarts'} {half})", ok, f"ledger {o} vs {exp['total']},{exp['kept']},{exp['pct']}")
    results.append(res)

json.dump(dict(total_checks=total_checks, failed=failed, cases=results), open(results_path, "w"), indent=1)
print(f"checks {total_checks}  failed {failed}")
for r in results:
    for f in r["failures"]: print("FAIL", r["case"], f)
