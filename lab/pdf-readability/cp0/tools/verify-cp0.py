#!/usr/bin/env python3
"""verify-cp0.py — Checkpoint 0 prototype checks (EXPERIMENT, read-only).

  python3 verify-cp0.py <productionLedger.json> <prototypeOutDir>

1. Player cards: every Player Breakdown value of every player in the production ledger appears
   on that player's card (4-up and 6-up); players with no recorded actions appear in the
   "No recorded actions" panel and their production row is all zero.
2. Timeline: every valid event id is rendered exactly once; real clocks are non-decreasing within
   each half; all Match Swing items are present exactly once.
3. Chain and intelligence pages: every number token the production page drew is present on
   the prototype (multiset containment).
4. Text: smallest size, texts narrowed by maxWidth, and Guardian-style overlaps (> 25 % of the
   smaller box) and clipping at the page edge.
Prints a JSON summary; exit code 0 always (this is evidence for review, not a gate).
"""
import json, re, sys, os
from collections import Counter

ledger_path, out = sys.argv[1], sys.argv[2]
L = json.load(open(ledger_path))
load = lambda v: json.load(open(os.path.join(out, v, "texts.json")))
res = {}

def title_of(p):
    t = [x for x in p["texts"] if x["y"] < 60 and x["x"] < 100]
    return t[0]["t"] if t else ""

# ── 1. Player cards ──────────────────────────────────────────────────────
COLS = ["score", "shots", "wides", "toWon", "toLost", "net", "koWon", "koLost", "frWon", "frCon", "actions"]
prod = {}   # (team, "#n") -> values
for p in L:
    if title_of(p) != "Player Breakdown":
        continue
    sub = next((x["t"] for x in p["texts"] if 70 < x["y"] < 100 and x["x"] < 100), "")
    team = sub.split("  ·  ")[0]
    for r in [x for x in p["texts"] if abs(x["x"] - 278) <= 4 and re.fullmatch(r"#\d+", x["t"]) and x["y"] > 250]:
        cells = sorted([x for x in p["texts"] if abs(x["y"] - r["y"]) <= 3 and x["x"] > 600], key=lambda x: x["x"])
        prod[(team, r["t"])] = [c["t"] for c in cells]

def card_texts(pages, hero_px):
    """Group each page's texts by card: a card starts at an '#n' header of size hero_px."""
    cards, idle = {}, {}
    for pg in pages:
        T = pg["texts"]
        sub = next((x["t"] for x in T if 90 < x["y"] < 160 and x["x"] < 160 and "  ·  " in x["t"]), "")
        team = sub.split("  ·  ")[0]
        heads = [x for x in T if abs(x["px"] - hero_px) < 0.6 and re.fullmatch(r"#\d+|—", x["t"])]
        for h in heads:
            # same column (x within the card), below the header, above the next header in that column
            below = [o for o in heads if abs(o["x"] - h["x"]) < 5 and o["y"] > h["y"]]
            ymax = min([o["y"] for o in below], default=1e9) - 20
            right = [o["x"] for o in heads if o["x"] > h["x"] + 50 and abs(o["y"] - h["y"]) < 5]
            xmax = min(right, default=1e9) - 20
            cards[(team, h["t"])] = [x["t"] for x in T if h["x"] - 10 <= x["x"] < xmax and h["y"] - 10 <= x["y"] < ymax]
        # idle panel chips (30 px, weight 500): "#n" or "#n Name"
        for x in T:
            if (abs(x["px"] - 30) < 0.6 or abs(x["px"] - 30 * PK) < 0.6) and "500" in x["font"] and re.match(r"#\d+", x["t"]):
                idle[(team, x["t"].split(" ")[0])] = True
    return cards, idle

PK = 1358 / 950
def score_ok(prod_score, toks):
    # "2-03 (9)" is shown as "2-03" plus "(9 pts)" (approved notation)
    m = re.fullmatch(r"(.*?)\s*\((\d+)\)", prod_score)
    if not m:
        return prod_score in toks
    return (prod_score in toks) or (m.group(1) in toks and any(re.fullmatch(r"\(%s pts?\)" % m.group(2), t) for t in toks))

for v, hero in (("cards-4", 52), ("cards-6", 46), ("cards-4-full", 52), ("p-cards", 52 * PK)):
    if not os.path.isdir(os.path.join(out, v)):
        continue
    cards, idle = card_texts(load(v), hero)
    missing, bad, idle_ok, idle_bad, absent = [], [], 0, [], []
    for key, vals in prod.items():
        if key in cards and all(x == "—" for x in vals) and "No recorded actions" in cards[key]:
            idle_ok += 1   # full variant: the card itself states "No recorded actions" (production: "—" in every cell)
        elif key in cards:
            toks = cards[key]
            rest = Counter(toks)
            for name, val in zip(COLS, vals):
                if name == "score":
                    if not score_ok(val, toks):
                        bad.append((key, name, val))
                    continue
                if rest[val] > 0:
                    rest[val] -= 1
                else:
                    bad.append((key, name, val))
        elif key in idle:
            if all(x in ("—", "0", "+0", "0-00 (0)") for x in vals):   # production prints "—" for no-action rows
                idle_ok += 1
            else:
                idle_bad.append((key, vals))
        else:
            absent.append(key)
    res[v] = {"productionRows": len(prod), "cards": len(cards), "valueMismatches": bad[:20], "valueMismatchCount": len(bad),
              "idlePanelPlayers": idle_ok, "idlePanelWithActions": idle_bad, "playersAbsent": absent}

# ── 2. Timeline ──────────────────────────────────────────────────────────
tlsrc = json.load(open(os.path.join(out, "timeline.json")))
def mmss(c):
    m = re.fullmatch(r"(\d+):(\d\d)", c or "")
    return int(m.group(1)) * 60 + int(m.group(2)) if m else None
for v in ("timeline", "timeline-portrait", "p-timeline"):
    if not os.path.isdir(os.path.join(out, v)):
        continue
    meta = [m for pg in load(v) for m in (pg.get("meta") or [])]
    ids = Counter(m["id"] for m in meta if "id" in m)
    valid = Counter(tlsrc["validIds"])
    order_err, last = [], {}
    period_seq = [m["period"] for m in meta if "id" in m]
    for m in meta:
        if "id" not in m:
            continue
        s = mmss(m["clock"])
        if s is None:
            continue
        if s < last.get(m["period"], -1):
            order_err.append(m)
        last[m["period"]] = s
    sw_src = Counter((s["clock"], s["text"]) for s in tlsrc["swing"] if s)
    sw_out = Counter((m["clock"], m["swing"]) for m in meta if "swing" in m)
    res[v] = {"validEvents": tlsrc["validEvents"], "rendered": sum(ids.values()),
              "missing": sorted(set(valid) - set(ids)), "duplicated": [k for k, n in ids.items() if n > 1],
              "notValid": sorted(set(ids) - set(valid)),
              "halvesInOrder": period_seq == sorted(period_seq), "clockOrderErrors": order_err[:10],
              "missingClock": sum(1 for m in meta if "id" in m and m["clock"] is None),
              "swingItems": sum(sw_src.values()), "swingRendered": sum(sw_out.values()), "swingMismatch": sw_src != sw_out}

# ── 3. Chain and intelligence pages: number-token containment ────────────
NUM = re.compile(r"(?<![\w.])[-+]?\d+(?:\.\d+)?%?(?![\dA-Za-z])")   # "1H"/"2H" are period names, not figures
def nums(texts):
    c = Counter()
    for t in texts:
        for n in NUM.findall(t):
            c[n.lstrip("+")] += 1
    return c
for v, title in (("turnover-chain", "Turnover Chain Analysis"), ("restart-chain", "Restart Chain Analysis"), ("intelligence", "Intelligence Summary"),
                 ("p-turnover", "Turnover Chain Analysis"), ("p-restart", "Restart Chain Analysis"), ("p-summary", "Match Summary"), ("p-pitch", "Shot Pitch Maps"), ("l-pitch", "Shot Pitch Maps")):
    p = next((p for p in L if title_of(p) == title), None)
    if not p or not os.path.isdir(os.path.join(out, v)):
        continue
    srcT = [x for x in p["texts"] if 90 < x["y"] < 1040 and not x.get("nested")]
    if v == "p-summary":   # the comparison table names each row once for both teams: check values, not row labels
        srcT = [x for x in srcT if x["align"] in ("right", "center")]
    src = nums([x["t"] for x in srcT])
    got = nums([x["t"] for pg in load(v) for x in pg["texts"] if x["y"] > 140 * (PK if pg["w"] < pg["h"] else 1)])
    short = {k: n - got[k] for k, n in src.items() if got[k] < n}
    res[v] = {"sourceNumbers": sum(src.values()), "missingNumbers": short}

# ── 4. Text size, narrowing, overlap, clipping ───────────────────────────
def box(t):
    h = t["px"] * 1.2
    x0 = t["x"] - (t["w"] if t["align"] == "right" else t["w"] / 2 if t["align"] == "center" else 0)
    y0 = t["y"] - (h / 2 if t["base"] == "middle" else h * 0.8 if t["base"] == "alphabetic" else 0)
    return x0, y0, x0 + t["w"], y0 + h
text = {}
for v in sorted(os.listdir(out)):
    f = os.path.join(out, v, "texts.json")
    if not os.path.isfile(f):
        continue
    pages = json.load(open(f))
    allT = [(i, t) for i, pg in enumerate(pages) for t in pg["texts"] if t["t"].strip()]
    narrowed = [(i + 1, t["t"], t["px"]) for i, t in allT if t.get("narrowed")]
    overl, clip = [], []
    for i, pg in enumerate(pages):
        T = [t for t in pg["texts"] if t["t"].strip()]
        B = [box(t) for t in T]
        for a in range(len(T)):
            x0, y0, x1, y1 = B[a]
            if x0 < 0 or x1 > pg["w"] + 0.5 or y0 < 0 or y1 > pg["h"]:
                clip.append((i + 1, T[a]["t"]))
            for b in range(a + 1, len(T)):
                X0, Y0, X1, Y1 = B[b]
                ix, iy = min(x1, X1) - max(x0, X0), min(y1, Y1) - max(y0, Y0)
                if ix > 0 and iy > 0:
                    small = min((x1 - x0) * (y1 - y0), (X1 - X0) * (Y1 - Y0))
                    if small > 0 and ix * iy / small > 0.25:
                        overl.append((i + 1, T[a]["t"], T[b]["t"]))
    text[v] = {"pages": len(pages), "minPx": min((t["px"] for _, t in allT), default=None),
               "under28": sorted({(t["t"], t["px"]) for _, t in allT if t["px"] < 28})[:10],
               "narrowed": narrowed[:10], "narrowedCount": len(narrowed), "overlaps": overl[:10], "overlapCount": len(overl), "clipped": clip[:10]}
res["text"] = text
print(json.dumps(res, indent=1, ensure_ascii=False))
