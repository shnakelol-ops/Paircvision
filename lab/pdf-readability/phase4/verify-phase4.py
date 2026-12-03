"""verify-phase4.py — light-theme refinement evidence (before = Hybrid checkpoint) (EXPERIMENT tooling; reads exports only).

    python3 verify-phase3.py <afterDir> <beforeDir> <timingGlobAfter> <timingGlobBefore> <outDir>

<afterDir>/<fx>/baseline and <beforeDir>/<fx>/baseline are export-trial.mjs outputs (theme
"baseline" = capture only) of the same saved match from this branch and from main (1b8c3ff).
Fixtures: A = football, C = hurling.

Checks and evidence:
  integrity      every page's statistics vs main: legacy pages — identical text sequence;
                 redesigned pages — identical numeric content; Player Breakdown — every row,
                 every value; chapter pages — every listed item
  sizes          effective size of every drawn text in the exported PDF (mm and printed pt),
                 texts under the 20 px minimum, texts narrowed to fit (exceptions)
  fonts          font families actually used per page
  aspect         pitch drawn vs pitch on the PDF page, before and after; pitch pixels identical
  pages, bytes, timing
  images         before/after per key page, phone-width views
"""
import glob, io, json, os, re, statistics, sys, warnings
from collections import Counter
warnings.filterwarnings("ignore")
import numpy as np
import pymupdf, pypdfium2 as pdfium
from PIL import Image, ImageDraw, ImageFont
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "tools"))  # noqa
from pdfpages import drawn_image_xref

AFTER, BEFORE, TA, TB, OUT = sys.argv[1:6]
os.makedirs(os.path.join(OUT, "compare"), exist_ok=True)
os.makedirs(os.path.join(OUT, "evidence"), exist_ok=True)
FONT = (glob.glob("/usr/share/fonts/truetype/roboto/**/Roboto-Medium.ttf", recursive=True) or [None])[0]
font = lambda px: ImageFont.truetype(FONT, px) if FONT else ImageFont.load_default()
PAGENUM = re.compile(r"^\d+ / \d+$")
NUM = re.compile(r"[-+]?\d+(?:[-/]\d+)?(?:\s?\(\d+\))?%?")
FIX = {"real-ballylanders-galbally": "football (real match, names anonymised)", "A-names": "football", "C-names": "hurling"}

def load(d, fx):
    b = os.path.join(d, fx, "baseline")
    return {"ledger": json.load(open(os.path.join(b, "ledger.json"))), "pdf": os.path.join(b, "full-review.pdf"), "dir": b}

def px(font_s):
    m = re.search(r"(\d+(?:\.\d+)?)px", font_s); return float(m.group(1)) if m else 0.0

def title(page):
    T = [r for r in page["texts"] if not PAGENUM.match(r["t"])]
    for r in T:
        if r["y"] < 80 and px(r["font"]) >= 30: return r["t"]
    for r in T:
        if re.match(r"^PART \d", r["t"]): return r["t"]
    return T[0]["t"] if T else ""

def texts(page, nested=None):
    return [r["t"] for r in page["texts"] if (nested is None or bool(r.get("nested")) == nested) and not PAGENUM.match(r["t"])]

def player_rows_before(ledger):
    rows = []
    for p in ledger:
        if title(p) != "Player Breakdown": continue
        by = {}
        for r in p["texts"]:
            if r["font"] in ("bold 18px sans-serif", "18px sans-serif") and r["y"] > 120: by.setdefault(round(r["y"], 1), []).append(r)
        for y in sorted(by):
            v = [r["t"] for r in sorted(by[y], key=lambda r: r["x"])]
            if len(v) == 13: rows.append(v)
    return rows

def player_rows_after(ledger):
    rows = []
    for p in ledger:
        if title(p) != "Player Breakdown": continue
        T = [r["t"] for r in p["texts"]]
        i = 0
        while i < len(T):
            if re.fullmatch(r"#\d+|—", T[i]) and i + 2 < len(T) and T[i] != "#" and T[i + 1] not in ("Player",):
                if T[i + 2] == "No recorded actions": rows.append([T[i], T[i + 1]] + ["—"] * 11); i += 3; continue
                rows.append(T[i:i + 13]); i += 13; continue
            i += 1
    return rows

def dashboard_pairs(ledger):
    """(page n, chart column, chart row, player number) -> values drawn on the player's bar row."""
    out, hidden = {}, 0
    dash = [p for p in ledger if title(p) == "Player Contributions Dashboard"]
    for k, p in enumerate(dash):
        T = [r for r in p["texts"] if r["y"] > 140]
        for r in T:
            if r["t"].startswith("+ ") and "more players" in r["t"]: hidden += int(r["t"].split()[1])
            m = re.match(r"^#(\d+)(?: .+)?$", r["t"])
            if not m: continue
            col = 0 if r["x"] < 620 else 1 if r["x"] < 1250 else 2
            row = 0 if r["y"] < 700 else 1
            vals = [q["t"] for q in sorted(T, key=lambda q: q["x"]) if q is not r and abs(q["y"] - r["y"]) <= 3 and r["x"] < q["x"] < r["x"] + 600]
            out[(k, col, row, int(m.group(1)))] = vals
    return out, hidden

def dashboard_check(lb, la):
    b, hb = dashboard_pairs(lb); a, ha = dashboard_pairs(la)
    common = set(a) & set(b)
    diff = {str(k): {"before": b[k], "after": a[k]} for k in common if b[k] != a[k]}
    return {"kind": "redesigned (dashboard values per player per chart)", "bars_before": len(b), "bars_after": len(a),
            "bars_compared": len(common), "value_differences": diff, "hidden_before": hb, "hidden_after": ha,
            "only_before": len(set(b) - set(a)), "only_after": len(set(a) - set(b)),
            "ok": not diff and len(set(b) - set(a)) <= ha and len(set(a) - set(b)) <= hb}

def integrity(fx):
    a, b = load(AFTER, fx), load(BEFORE, fx)
    A = {title(p): p for p in a["ledger"]}; B = {title(p): p for p in b["ledger"]}
    res = {"pages_before": len(b["ledger"]), "pages_after": len(a["ledger"]), "pages": {}}
    native = {"Match Summary", "Scoring Breakdown", "Match Swing Timeline", "Opposition Facts", "Understanding PáircVision Analytics"}
    for t, bp in B.items():
        if t == "Player Breakdown" or t.startswith("PART ") or t == "Player Contributions Dashboard": continue
        ap = A.get(t)
        if ap is None: res["pages"][t] = {"ok": False, "why": "page missing after"}; continue
        if t in native:
            nb = Counter(n for s in texts(bp) for n in NUM.findall(s)); na = Counter(n for s in texts(ap) for n in NUM.findall(s))
            missing = nb - na
            # Every string the old page printed (wrapping may differ): joined-text containment.
            joined = " ".join(texts(ap))
            lost = [x for x in texts(bp) if x.strip() and x not in joined and x.upper() not in joined and x.strip('"') not in joined]
            res["pages"][t] = {"kind": "redesigned", "numbers_before": sum(nb.values()), "missing_numbers": dict(missing), "strings_not_found": lost[:10], "ok": not missing}
        else:
            tb, ta = texts(bp), texts(ap)
            res["pages"][t] = {"kind": "legacy (Option C, A4 frame)", "texts": len(tb), "identical_text_sequence": tb == ta, "ok": tb == ta}
    # Chapters: every item and line of the divider is still there.
    for p in b["ledger"]:
        t = title(p)
        if not t.startswith("PART "): continue
        ap = next((q for q in a["ledger"] if title(q) == t), None)
        norm = lambda s: re.sub(r"^[·\s]+", "", s).strip()
        # Lines may be wrapped differently: every original string must appear in the page's text.
        joined = " ".join(norm(s) for s in texts(ap)) if ap else ""
        miss = sorted(x for x in {norm(s) for s in texts(p)} if x and x not in joined)
        res["pages"][t] = {"kind": "redesigned chapter", "missing_strings": miss, "ok": not miss}
    res["pages"]["Player Contributions Dashboard"] = dashboard_check(b["ledger"], a["ledger"])
    rb, ra = player_rows_after(b["ledger"]), player_rows_after(a["ledger"])
    ra = [[r[0], r[0] if r[1] == "Name not recorded" else r[1]] + r[2:] for r in ra]
    res["pages"]["Player Breakdown"] = {"kind": "redesigned (dashboard + table)", "rows_before": len(rb), "rows_after": len(ra),
                                        "identical_rows": rb == ra, "ok": rb == ra,
                                        "first_difference": next(([x, y] for x, y in zip(rb, ra) if x != y), None)}
    res["all_ok"] = all(v["ok"] for v in res["pages"].values())
    return res

def sizes(fx, which):
    d = load(AFTER if which == "after" else BEFORE, fx)
    out = {}
    for p in d["ledger"]:
        t = title(p); recs = []
        for r in p["texts"]:
            s = px(r["font"])
            if which == "before":   # 1920×1080 stretched onto A4: 0.1547 mm across, 0.1944 mm down
                h, w, fam = s * 0.1944, s * 0.1547, "system sans-serif"
            elif "PV Inter" not in r["font"]:   # legacy page, drawn 1:1 on A4, device sans-serif
                h = w = s * 0.1547; fam = "system"
            else:                    # redesigned A4 page, 1:1
                h = w = s * 0.1547; fam = "PV Inter" if "PV Inter" in r["font"] else "system"
            recs.append({"px": s, "h_mm": h, "w_mm": w, "fam": fam, "narrowed": r.get("maxWidth") is not None and "PV Inter" in r["font"]})
        if not recs: continue
        hs = sorted(x["h_mm"] for x in recs)
        out.setdefault(t, {"texts": 0, "min_px": 999, "min_h_mm": 99, "median_h_mm": [], "below_20px": 0, "narrowed": 0, "fonts": Counter()})
        o = out[t]
        o["texts"] += len(recs); o["min_px"] = min(o["min_px"], min(x["px"] for x in recs)); o["min_h_mm"] = min(o["min_h_mm"], hs[0])
        o["median_h_mm"] += hs; o["below_20px"] += sum(1 for x in recs if x["px"] < 20); o["narrowed"] += sum(1 for x in recs if x["narrowed"])
        o["fonts"].update(x["fam"] for x in recs)
    for o in out.values():
        o["median_h_mm"] = round(statistics.median(o["median_h_mm"]), 2); o["min_h_mm"] = round(o["min_h_mm"], 2)
        o["min_pt"] = round(o["min_h_mm"] / 25.4 * 72, 1); o["fonts"] = dict(o["fonts"])
    return out

def render(pdf, i, w):
    doc = pdfium.PdfDocument(pdf); pg = doc[i]; pw, _ = pg.get_size()
    return pg.render(scale=w / pw).to_pil().convert("RGB")

def labelled(img, text):
    out = Image.new("RGB", (img.width, img.height + 64), "white"); out.paste(img, (0, 64))
    ImageDraw.Draw(out).text((16, 14), text, fill="#0f172a", font=font(30)); return out

def side(a, b, gap=20):
    g = Image.new("RGB", (a.width + b.width + gap * 3, max(a.height, b.height) + gap * 2), "#cbd5e1")
    g.paste(a, (gap, gap)); g.paste(b, (a.width + gap * 2, gap)); return g

def page_index(ledger, t):
    return next(i for i, p in enumerate(ledger) if title(p) == t)

def turf_bbox(img):
    a = np.asarray(img).astype(int); r, g, b = a[..., 0], a[..., 1], a[..., 2]
    m = (g > r + 18) & (g > b + 4) & (g < 140)          # dark pitch greens
    ys, xs = np.where(m)
    if not len(xs): return None
    # first pitch: largest connected-ish block in the left half, top half
    sel = (xs < img.width * 0.5) & (ys < img.height * 0.55)
    xs, ys = xs[sel], ys[sel]
    return [int(np.percentile(xs, 0.5)), int(np.percentile(ys, 0.5)), int(np.percentile(xs, 99.5)), int(np.percentile(ys, 99.5))]

def aspect(fx):
    a, b = load(AFTER, fx), load(BEFORE, fx)
    t = "Shot Pitch Maps"
    ia, ib = page_index(a["ledger"], t), page_index(b["ledger"], t)
    can_b = Image.open(os.path.join(b["dir"], "pages", f"p{ib + 1:02d}.png")).convert("RGB")
    can_a = Image.open(os.path.join(a["dir"], "pages", f"p{ia + 1:02d}.png")).convert("RGB")
    pdf_b = render(b["pdf"], ib, 1920); pdf_a = render(a["pdf"], ia, 1920)
    r = lambda bb: round((bb[2] - bb[0]) / (bb[3] - bb[1]), 3)
    bb = {k: turf_bbox(v) for k, v in {"before_canvas": can_b, "before_pdf": pdf_b, "after_canvas": can_a, "after_pdf": pdf_a}.items()}
    res = {k: {"bbox": v, "width_over_height": r(v)} for k, v in bb.items()}
    res["before_distortion"] = round(res["before_canvas"]["width_over_height"] / res["before_pdf"]["width_over_height"], 3)
    res["after_distortion"] = round(res["after_canvas"]["width_over_height"] / res["after_pdf"]["width_over_height"], 3)
    # Pitch pixels: the legacy page is copied 1:1 with a 139 px top band; compare the turf region.
    x0, y0, x1, y1 = bb["before_canvas"]
    pb = np.asarray(can_b).astype(int)[y0:y1, x0:x1]
    pa = np.asarray(can_a).astype(int)[y0:y1, x0:x1]
    diff = np.abs(pa - pb).max(axis=2)
    res["pitch_pixels_identical_pct"] = round(100 * float((diff == 0).mean()), 3)
    res["pitch_pixels_max_diff"] = int(diff.max())
    # Evidence image: the same pitch, as it appears on the printed page before and after.
    def crop_pdf(img, bbx, scale_y):
        return img.crop((bbx[0], int(bbx[1]), bbx[2], int(bbx[3])))
    ev = side(labelled(crop_pdf(pdf_b, bb["before_pdf"], 1), f"Before: on the PDF page  (w/h {res['before_pdf']['width_over_height']})"),
              labelled(crop_pdf(pdf_a, bb["after_pdf"], 1), f"After: on the PDF page  (w/h {res['after_pdf']['width_over_height']})"))
    ev.save(os.path.join(OUT, "evidence", f"{fx}-pitch-aspect.jpg"), quality=90)
    return res

def compare_images(fx):
    a, b = load(AFTER, fx), load(BEFORE, fx)
    made = []
    pairs = [("Match Summary", "Match Summary"), ("Understanding PáircVision Analytics", "Understanding PáircVision Analytics"),
             ("PART 1 — MATCH FACTS", "PART 1 — MATCH FACTS"), ("PART 2 — POSSESSION FACTS", "PART 2 — POSSESSION FACTS"),
             ("PART 3 — GAME ORIGIN / CHAIN ANALYSIS", "PART 3 — GAME ORIGIN / CHAIN ANALYSIS"),
             ("Player Contributions Dashboard", "Player Contributions Dashboard"), ("Opposition Facts", "Opposition Facts"), ("Player Breakdown", "Player Breakdown")]
    for k, (tb, ta) in enumerate(pairs):
        ib, ia = page_index(b["ledger"], tb), page_index(a["ledger"], ta)
        img = side(labelled(render(b["pdf"], ib, 1500), f"Before (Hybrid checkpoint): {tb}"), labelled(render(a["pdf"], ia, 1500), f"After (light theme): {ta}"))
        p = os.path.join(OUT, "compare", f"{fx}-{k + 1:02d}-{re.sub(r'[^a-z0-9]+', '-', ta.lower()).strip('-')}.jpg")
        img.save(p, quality=86); made.append(os.path.relpath(p, OUT))
        if fx == "real-ballylanders-galbally" and ta in ("Match Summary", "Player Breakdown", "Player Contributions Dashboard", "Match Swing Timeline"):
            ph = Image.new("RGB", (1120, 0))
            top, bot = labelled(render(b["pdf"], ib, 1080), "Before"), labelled(render(a["pdf"], ia, 1080), "After")
            g = Image.new("RGB", (1080 + 40, top.height + bot.height + 60), "#cbd5e1"); g.paste(top, (20, 20)); g.paste(bot, (20, top.height + 40))
            p = os.path.join(OUT, "compare", f"phone-{fx}-{re.sub(r'[^a-z0-9]+', '-', ta.lower()).strip('-')}.jpg"); g.save(p, quality=88); made.append(os.path.relpath(p, OUT))
    return made

def timing(glob_pat):
    runs = {}
    for f in glob.glob(glob_pat):
        j = json.load(open(f)); fx = f.split(os.sep)[-3]
        runs.setdefault(fx, []).append(j["wallMs"])
    return {fx: {"runs_ms": sorted(v), "median_ms": statistics.median(v)} for fx, v in runs.items()}

metrics = {"fixtures": {}}
for fx in ("real-ballylanders-galbally", "A-names", "C-names"):
    a, b = load(AFTER, fx), load(BEFORE, fx)
    m = {"sport": FIX[fx], "integrity": integrity(fx), "sizes_after": sizes(fx, "after"), "sizes_before": sizes(fx, "before"),
         "aspect": aspect(fx), "pages": {"before": len(b["ledger"]), "after": len(a["ledger"])},
         "pdf_bytes": {"before": os.path.getsize(b["pdf"]), "after": os.path.getsize(a["pdf"])},
         "images": compare_images(fx)}
    metrics["fixtures"][fx] = m
metrics["timing_after"] = timing(TA); metrics["timing_before"] = timing(TB)
json.dump(metrics, open(os.path.join(OUT, "metrics.json"), "w"), indent=1, default=lambda o: dict(o))
for fx, m in metrics["fixtures"].items():
    print(fx, m["sport"], "pages", m["pages"], "bytes", m["pdf_bytes"], "integrity all_ok", m["integrity"]["all_ok"])
    for t, v in m["integrity"]["pages"].items():
        if not v["ok"]: print("   NOT OK", t, {k: v[k] for k in v if k not in ("ok",)})
    print("   aspect", {k: m["aspect"][k] for k in ("before_distortion", "after_distortion", "pitch_pixels_identical_pct", "pitch_pixels_max_diff")})
print("timing", metrics["timing_after"], metrics["timing_before"])
