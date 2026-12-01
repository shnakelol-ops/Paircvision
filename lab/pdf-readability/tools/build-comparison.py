"""build-comparison.py — PDF visual readability EXPERIMENT: comparison set + metrics.

    python3 build-comparison.py <trialsDir> <outDir>

<trialsDir> is what run-trials.sh wrote: {full,sparse}/{baseline,refined-dark,
professional-light}/ with full-review.pdf, pages/pNN.png, ledger.json, strokes.json,
and timing-N/<theme>-timing/timing.json.

Writes to <outDir>:
  pdf/{full,sparse}/{0-baseline,A-refined-dark,B-professional-light,C-hybrid}.pdf
      The six representative pages, taken unchanged from the PDF the app downloaded
      (same JPEG streams, same A4 page geometry). C takes the cover and the chapter
      page from A and the four analytical pages from B.
  compare/{full,sparse}-NN-<page>.jpg     2×2 grid, same page in all four designs
  closeups/<name>.png                     same region in all four designs, 2× zoom
  device/<name>.png                       simulated device views
  metrics.json                            integrity, contrast, size, timing evidence

Requires: pymupdf, pypdfium2, pillow, numpy.
"""
import json, os, sys, re, glob, statistics, warnings
from collections import Counter
warnings.filterwarnings("ignore")
import numpy as np
import pymupdf
import pypdfium2 as pdfium
from PIL import Image, ImageDraw, ImageFont
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from pdfpages import drawn_image_xref, copy_page_only_its_image

TRIALS, OUT = sys.argv[1], sys.argv[2]
THEMES = ["baseline", "refined-dark", "professional-light"]
DESIGNS = [("0-baseline", "Current production (baseline)"), ("A-refined-dark", "Option A — Refined Dark"),
           ("B-professional-light", "Option B — Professional Light"), ("C-hybrid", "Option C — Hybrid Professional")]
REP = [("Match Overview", lambda t: "Match Summary" in t),
       ("Part 1 — Match Facts", lambda t: "PART 1 — MATCH FACTS" in t),
       ("Scoring Breakdown", lambda t: "Scoring Breakdown" in t),
       ("Match Swing Timeline", lambda t: "Match Swing Timeline" in t),
       ("Shot & Scoring Efficiency", lambda t: "Shot & Scoring Efficiency" in t),
       ("Player Breakdown", lambda t: "Player Breakdown" in t)]
DARK_IN_HYBRID = {"Match Overview", "Part 1 — Match Facts"}
CW, CH = 1920, 1080
for d in ["pdf/full", "pdf/sparse", "compare", "closeups", "device"]:
    os.makedirs(os.path.join(OUT, d), exist_ok=True)
FONT = "/usr/share/fonts/truetype/roboto/unhinted/RobotoTTF/Roboto-Medium.ttf"
if not os.path.exists(FONT):
    FONT = (glob.glob("/usr/share/fonts/truetype/roboto/**/Roboto-Medium.ttf", recursive=True) or [None])[0]
def font(px): return ImageFont.truetype(FONT, px) if FONT else ImageFont.load_default()

def load(fx, theme):
    d = os.path.join(TRIALS, fx, theme)
    return {"dir": d, "ledger": json.load(open(os.path.join(d, "ledger.json"))),
            "strokes": json.load(open(os.path.join(d, "strokes.json"))), "pdf": os.path.join(d, "full-review.pdf")}

def page_index(ledger):
    idx = {}
    for name, test in REP:
        for p in ledger:
            # Title texts are drawn near the top; the chapter title is larger and lower.
            if any(test(r["t"]) and r["y"] < 330 for r in p["texts"]):
                idx[name] = p["page"]; break
    return idx

def theme_for(design, name):
    if design == "0-baseline": return "baseline"
    if design == "A-refined-dark": return "refined-dark"
    if design == "B-professional-light": return "professional-light"
    return "refined-dark" if name in DARK_IN_HYBRID else "professional-light"

# ── colour / contrast ─────────────────────────────────────────────────────────
def parse(c):
    m = re.match(r"#([0-9a-f]{6})$", c, re.I)
    if m: n = int(m.group(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 1.0]
    m = re.match(r"rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)", c)
    if m: return [float(m.group(1)), float(m.group(2)), float(m.group(3)), float(m.group(4) or 1)]
    return None
def lin(v): v = v / 255; return v / 12.92 if v <= 0.03928 else ((v + 0.055) / 1.055) ** 2.4
def L(rgb): return 0.2126 * lin(rgb[0]) + 0.7152 * lin(rgb[1]) + 0.0722 * lin(rgb[2])
def ratio(a, b): la, lb = L(a), L(b); return (max(la, lb) + 0.05) / (min(la, lb) + 0.05)
def px_of(font_s):
    m = re.search(r"(\d+(?:\.\d+)?)px", font_s); return float(m.group(1)) if m else 16.0
def is_bold(font_s): return bool(re.search(r"\bbold\b|\b[6-9]00\b", font_s))

def text_box(r):
    s = px_of(r["font"]); w = r["w"]; x = r["x"]; y = r["y"]
    al = r.get("align", "left"); base = r.get("base", "alphabetic")
    x0 = x if al in ("left", "start") else x - w if al in ("right", "end") else x - w / 2
    if base == "middle": y0 = y - s * 0.5
    elif base == "top" or base == "hanging": y0 = y
    elif base == "bottom" or base == "ideographic": y0 = y - s
    else: y0 = y - s * 0.78
    return [x0, y0, x0 + w, y0 + s]

def bg_under(img, box):
    """Background = most common colour on a 3px ring just outside the text box."""
    x0, y0, x1, y1 = [int(round(v)) for v in box]
    H, W = img.shape[:2]
    x0, y0 = max(0, x0 - 4), max(0, y0 - 3); x1, y1 = min(W - 1, x1 + 4), min(H - 1, y1 + 3)
    if x1 <= x0 or y1 <= y0: return None
    ring = np.concatenate([img[y0, x0:x1], img[y1, x0:x1], img[y0:y1, x0], img[y0:y1, x1]])
    c = Counter(map(tuple, ring)).most_common(1)
    return list(c[0][0]) if c else None

def contrast_records(fx, theme, pages):
    data = load(fx, theme)
    out = []
    for p in data["ledger"]:
        if pages and p["page"] not in pages: continue
        img = np.asarray(Image.open(os.path.join(data["dir"], "pages", f"p{p['page']:02d}.png")).convert("RGB"))
        for r in p["texts"]:
            if r.get("nested") or not r["t"].strip(): continue
            c = parse(r["fill"])
            if not c: continue
            bg = bg_under(img, text_box(r))
            if bg is None: continue
            a = c[3] * r.get("ga", 1)
            eff = [c[i] * a + bg[i] * (1 - a) for i in range(3)]
            s = px_of(r["font"]); bold = is_bold(r["font"])
            # "Large" per WCAG (18pt, or 14pt bold) at printed A4 size: 1 canvas px = 297mm/1920 = 0.44pt.
            large = s >= 41 or (bold and s >= 32)
            out.append({"page": p["page"], "t": r["t"][:40], "px": s, "bold": bold, "large": large,
                        "ratio": round(ratio(eff, bg), 2), "fill": r["fill"], "orig": r.get("orig", r["fill"]), "bg": bg})
    return out

def contrast_summary(recs):
    if not recs: return {}
    need = lambda r: 3.0 if r["large"] else 4.5
    fails = [r for r in recs if r["ratio"] < need(r)]
    small = [r for r in recs if not r["large"]]
    blue = [r for r in recs if re.match(r"#(7dd3fc|60a5fa|818cf8|38bdf8)", r["orig"])]
    return {
        "texts": len(recs), "below_wcag": len(fails), "pct_pass": round(100 * (1 - len(fails) / len(recs)), 1),
        "min_ratio": min(r["ratio"] for r in recs),
        "median_ratio_small_text": round(statistics.median(r["ratio"] for r in small), 2) if small else None,
        "p10_ratio_small_text": round(float(np.percentile([r["ratio"] for r in small], 10)), 2) if small else None,
        "blue_source_texts": len(blue),
        "worst": sorted(({"page": r["page"], "text": r["t"], "px": r["px"], "ratio": r["ratio"], "fill": r["fill"]} for r in fails), key=lambda r: r["ratio"])[:12],
    }

# ── integrity ─────────────────────────────────────────────────────────────────
def overlaps(a, b, pad=0.5):
    return a[0] < b[2] - pad and b[0] < a[2] - pad and a[1] < b[3] - pad and b[1] < a[3] - pad

def integrity(fx, theme):
    base = load(fx, "baseline")["ledger"]; th = load(fx, theme)["ledger"]
    res = {"pages_baseline": len(base), "pages_theme": len(th), "text_mismatch": [], "position_mismatch": 0,
           "size_mismatch": 0, "weight_changes": 0, "max_width_growth_px": 0.0, "new_overlaps": [], "numbers_equal": True}
    for pb, pt in zip(base, th):
        tb = [r for r in pb["texts"] if not r.get("nested")]; tt = [r for r in pt["texts"] if not r.get("nested")]
        if [r["t"] for r in tb] != [r["t"] for r in tt]:
            res["text_mismatch"].append(pb["page"])
        nb = Counter(re.findall(r"[-+]?\d+(?:\.\d+)?%?", " ".join(r["t"] for r in tb)))
        nt = Counter(re.findall(r"[-+]?\d+(?:\.\d+)?%?", " ".join(r["t"] for r in tt)))
        if nb != nt: res["numbers_equal"] = False
        for a, b in zip(tb, tt):
            if (a["x"], a["y"]) != (b["x"], b["y"]): res["position_mismatch"] += 1
            if px_of(a["font"]) != px_of(b["font"]): res["size_mismatch"] += 1
            if a["font"] != b["font"]: res["weight_changes"] += 1
            res["max_width_growth_px"] = max(res["max_width_growth_px"], round(b["w"] - a["w"], 1))
        # Overlaps that exist in the theme but not in the baseline.
        bb_b = [text_box(r) for r in tb]; bb_t = [text_box(r) for r in tt]
        for i in range(len(bb_t)):
            for j in range(i + 1, len(bb_t)):
                if overlaps(bb_t[i], bb_t[j]) and not overlaps(bb_b[i], bb_b[j]):
                    res["new_overlaps"].append({"page": pb["page"], "a": tt[i]["t"][:30], "b": tt[j]["t"][:30]})
    res["ok"] = (not res["text_mismatch"] and res["position_mismatch"] == 0 and res["size_mismatch"] == 0
                 and res["numbers_equal"] and len(base) == len(th))
    return res

# ── assembly ──────────────────────────────────────────────────────────────────
def assemble(fx):
    idx = page_index(load(fx, "baseline")["ledger"])
    for t in THEMES[1:]:
        assert page_index(load(fx, t)["ledger"]) == idx, f"page order differs in {t}"
    docs = {t: pymupdf.open(load(fx, t)["pdf"]) for t in THEMES}
    paths = {}
    for design, _ in DESIGNS:
        # jsPDF gives every page one shared resource dictionary listing all page
        # images, so a plain page copy would carry all 30 JPEGs along. Each trial
        # page is copied with a Resources dict naming only the image it draws
        # (same image object, same JPEG bytes — asserted — same content stream).
        out = pymupdf.open()
        for name, _ in REP:
            copy_page_only_its_image(docs[theme_for(design, name)], idx[name] - 1, out)
        out.set_metadata({"title": f"PáircVision Full Review — readability trial — {design}", "creator": "lab/pdf-readability (experiment)"})
        path = os.path.join(OUT, "pdf", fx, f"{design}.pdf")
        out.save(path, garbage=4, deflate=False)
        paths[design] = path
    return idx, paths

def render(pdf_path, page_no, width_px):
    doc = pdfium.PdfDocument(pdf_path); pg = doc[page_no]
    w, _ = pg.get_size()
    return pg.render(scale=width_px / w).to_pil().convert("RGB")

def label(img, text, sub=None):
    bar = 64
    out = Image.new("RGB", (img.width, img.height + bar), "#ffffff")
    out.paste(img, (0, bar))
    d = ImageDraw.Draw(out)
    d.text((18, 12), text, fill="#0f172a", font=font(30))
    if sub: d.text((img.width - 18, 20), sub, fill="#475569", font=font(22), anchor="ra")
    return out

def grid(cells, cols=2, gap=16):
    w, h = cells[0].size
    rows = (len(cells) + cols - 1) // cols
    g = Image.new("RGB", (cols * w + (cols + 1) * gap, rows * h + (rows + 1) * gap), "#cbd5e1")
    for i, c in enumerate(cells):
        g.paste(c, (gap + (i % cols) * (w + gap), gap + (i // cols) * (h + gap)))
    return g

# Close-up regions in canvas pixels (1920×1080): (page, name, x0, y0, x1, y1)
CLOSEUPS = [
    ("Match Overview", "small-labels-kickouts-table", 500, 270, 940, 520),
    ("Match Overview", "header-and-team-strip", 0, 0, 760, 330),
    ("Part 1 — Match Facts", "chapter-secondary-text", 60, 160, 1000, 790),
    ("Scoring Breakdown", "headline-and-table", 200, 120, 1720, 620),
    ("Match Swing Timeline", "timeline-labels", 0, 70, 900, 420),
    ("Shot & Scoring Efficiency", "dense-source-table", 0, 360, 600, 700),
    ("Player Breakdown", "dense-player-table-header", 260, 100, 1100, 430),
    ("Player Breakdown", "chips-and-wordmark", 1500, 0, 1920, 120),
]

def closeups(fx, idx, paths):
    ZW = 3840  # 2× the canvas width: every canvas pixel visible
    ZH = round(ZW * 210 / 297)
    sy = ZH / CH; sx = ZW / CW
    made = []
    for name, cname, x0, y0, x1, y1 in CLOSEUPS:
        order = [n for n, _ in REP].index(name)
        cells = []
        for design, title in DESIGNS:
            full = render(paths[design], order, ZW)
            crop = full.crop((round(x0 * sx), round(y0 * sy), round(x1 * sx), round(y1 * sy)))
            maxw = 1400
            if crop.width > maxw: crop = crop.resize((maxw, round(crop.height * maxw / crop.width)), Image.LANCZOS)
            cells.append(label(crop, title))
        g = grid(cells, cols=2)
        p = os.path.join(OUT, "closeups", f"{fx}-{cname}.png"); g.save(p, optimize=True); made.append(p)
    return made

def comparisons(fx, idx, paths):
    made = []
    for order, (name, _) in enumerate(REP):
        cells = [label(render(paths[d], order, 1600), t, f"{name} · {fx} fixture") for d, t in DESIGNS]
        g = grid(cells, cols=2)
        p = os.path.join(OUT, "compare", f"{fx}-{order + 1:02d}-{re.sub(r'[^a-z0-9]+', '-', name.lower()).strip('-')}.jpg")
        g.save(p, quality=90, optimize=True); made.append(p)
    return made

# ── simulated devices ─────────────────────────────────────────────────────────
DEVICES = [  # name, rendered page width in device pixels, CSS px per device px (for physical size)
    ("android-portrait-fit-width", 1080, 2.625),   # 412 CSS px wide, DPR 2.625 (Pixel 7 class)
    ("android-landscape-fit-page", 1218, 2.625),   # page height = 412·2.625·0.8 usable → width by A4 ratio
    ("tablet-fit-page", 1550, 2.0),                # 10" tablet landscape, page fits ~775 CSS px tall
    ("laptop-fit-page", 1210, 1.25),               # 1920×1080 laptop @125% scaling, Edge fit-to-page
    ("a4-print-300dpi", 3508, 1.0),
]

def device_views(fx, idx, paths):
    made = []
    for dev, width, _ in DEVICES:
        if dev == "a4-print-300dpi":
            # Greyscale print simulation of the densest pages.
            for order in (0, 4):
                cells = [label(render(paths[d], order, 1400).convert("L").convert("RGB"), t, "greyscale A4 print") for d, t in DESIGNS]
                p = os.path.join(OUT, "device", f"{fx}-greyscale-{order + 1:02d}.jpg"); grid(cells).save(p, quality=88); made.append(p)
            continue
        if fx != "full": continue
        order = 5  # Player Breakdown — the densest table
        cells = []
        for d, t in DESIGNS:
            im = render(paths[d], order, width)
            # Show the physical result at 1:1 device pixels, cropped to a phone-sized window.
            crop = im.crop((0, 0, min(width, 1080), min(im.height, 760)))
            cells.append(label(crop, t, dev))
        p = os.path.join(OUT, "device", f"{fx}-{dev}-player-breakdown.png"); grid(cells).save(p, optimize=True); made.append(p)
    return made

def smallest_text_physical(ledger, pages):
    sizes = [px_of(r["font"]) for p in ledger if p["page"] in pages for r in p["texts"] if not r.get("nested")]
    m = min(sizes)
    res = {"smallest_canvas_px": m}
    for dev, width, dpr in DEVICES:
        dev_px = m * width / CW * (210 / 297) / (CH / CW)  # vertical stretch of the A4 page applies to glyph height
        res[dev] = {"glyph_height_device_px": round(dev_px, 1), "glyph_height_css_px": round(dev_px / dpr, 1)}
    res["a4-print-mm"] = round(m * (210 / CH), 2)
    return res

# ── jpeg / sharpness evidence ─────────────────────────────────────────────────
def jpeg_text_error(fx, theme, idx):
    data = load(fx, theme); doc = pymupdf.open(data["pdf"]); errs = []
    for name, _ in REP:
        pno = idx[name]
        xref, _ = drawn_image_xref(doc, pno - 1)
        jpg = np.asarray(Image.open(__import__("io").BytesIO(doc.extract_image(xref)["image"])).convert("RGB")).astype(int)
        png = np.asarray(Image.open(os.path.join(data["dir"], "pages", f"p{pno:02d}.png")).convert("RGB")).astype(int)
        mask = np.zeros(png.shape[:2], bool)
        for r in data["ledger"][pno - 1]["texts"]:
            x0, y0, x1, y1 = [int(v) for v in text_box(r)]
            mask[max(0, y0):max(0, y1), max(0, x0):max(0, x1)] = True
        errs.append(float(np.abs(jpg - png).max(axis=2)[mask].mean()))
    return round(sum(errs) / len(errs), 2)

# Semantic text colours ("for" green / "against" red) as each theme draws them.
SEMANTIC = {"0-baseline": ("#4ade80", "#fb7185"), "A-refined-dark": ("#4ade80", "#fc8181"),
            "B-professional-light": ("#166534", "#b91c1c"), "C-hybrid": ("#166534", "#b91c1c")}

def print_metrics(paths):
    res = {}
    for design, _ in DESIGNS:
        cov = []
        for order in range(len(REP)):
            g = np.asarray(render(paths[design], order, 1200).convert("L")).astype(float)
            cov.append(100 * (255 - g).mean() / 255)
        gcol, rcol = (parse(c)[:3] for c in SEMANTIC[design])
        res[design] = {"toner_coverage_pct_mean": round(sum(cov) / len(cov), 1),
                       "toner_coverage_pct_per_page": [round(c, 1) for c in cov],
                       "greyscale_ratio_for_vs_against_text": round(ratio(gcol, rcol), 2)}
    return res

def main():
    metrics = {"fixtures": {}}
    for fx in ("full", "sparse"):
        idx, paths = assemble(fx)
        m = {"representative_pages_in_full_report": idx, "pdf": {}, "integrity": {}, "contrast": {}, "jpeg_text_mae": {}}
        for design, _ in DESIGNS:
            m["pdf"][design] = {"path": os.path.relpath(paths[design], OUT), "bytes": os.path.getsize(paths[design])}
        for t in THEMES:
            m["pdf"][f"full-report-{t}"] = {"bytes": os.path.getsize(load(fx, t)["pdf"]), "pages": len(load(fx, t)["ledger"])}
        for t in THEMES[1:]:
            m["integrity"][t] = integrity(fx, t)
        rep_pages = set(idx.values())
        per = {t: contrast_records(fx, t, rep_pages) for t in THEMES}
        for design, _ in DESIGNS:
            recs = []
            for name, _ in REP:
                recs += [r for r in per[theme_for(design, name)] if r["page"] == idx[name]]
            m["contrast"][design] = contrast_summary(recs)
        for t in THEMES:
            m["jpeg_text_mae"][t] = jpeg_text_error(fx, t, idx)
        m["contrast_all_pages"] = {t: contrast_summary(contrast_records(fx, t, None)) for t in THEMES}
        lines = {}
        for t in THEMES:
            st = load(fx, t)["strokes"]
            L = [l for p in st if p["page"] in rep_pages for l in p["lines"]]
            lines[t] = {"straight_lines_requested": len(L), "straight_lines_drawn": sum(1 for l in L if l.get("drawn", True)),
                        "drawn_alpha_below_0_15": sum(1 for l in L if l.get("drawn", True) and (parse(l["style"]) or [0, 0, 0, 1])[3] * l.get("ga", 1) < 0.15)}
        m["lines"] = lines
        m["smallest_text"] = smallest_text_physical(load(fx, "baseline")["ledger"], rep_pages)
        m["print"] = print_metrics(paths)
        m["images"] = {"compare": comparisons(fx, idx, paths), "closeups": closeups(fx, idx, paths) if fx == "full" else [], "device": device_views(fx, idx, paths)}
        m["images"] = {k: [os.path.relpath(p, OUT) for p in v] for k, v in m["images"].items()}
        metrics["fixtures"][fx] = m
    timing = {}
    for t in THEMES:
        runs = [json.load(open(f)) for f in sorted(glob.glob(os.path.join(TRIALS, "timing-*", f"{t}-timing", "timing.json")))]
        if runs:
            timing[t] = {"runs_ms": [r["wallMs"] for r in runs], "median_ms": statistics.median(r["wallMs"] for r in runs),
                         "heap_peak_mb": round(max((r["heapPeakSampled"] or 0) for r in runs) / 1e6, 1)}
    metrics["timing_full_report_30_pages"] = timing
    json.dump(metrics, open(os.path.join(OUT, "metrics.json"), "w"), indent=1)
    print(json.dumps({fx: {"integrity": {t: v["ok"] for t, v in m["integrity"].items()},
                           "contrast": {d: (c.get("pct_pass"), c.get("below_wcag"), c.get("median_ratio_small_text")) for d, c in m["contrast"].items()}}
                      for fx, m in metrics["fixtures"].items()}, indent=1))

main()
