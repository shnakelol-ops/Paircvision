"""build-phase2.py — Phase 2 deliverables from a run-all.sh output (EXPERIMENT).

    python3 build-phase2.py <runDir> <outDir>

Writes:
  pdf/<fx>/PHASE2-TRIALS-<fx>.pdf   one file: font comparison, current vs every trial, in order
  pdf/<fx>/<variant>.pdf            each trial on its own; current-*.pdf = production pages
                                    (Option C light, from the PDF the app downloaded)
  compare/<fx>-<variant>.jpg        current | trial, side by side, first page
  phone/<fx>-<variant>.jpg          1080 px wide (a phone screen, page at fit-to-width):
                                    current on top, trial below
  fonts/*.png                       font comparison pages
  metrics.json                      sizes (canvas px, printed mm, phone CSS px), page counts,
                                    build time, PDF size, memory
"""
import json, os, re, statistics, sys, warnings, glob
warnings.filterwarnings("ignore")
import pymupdf, pypdfium2 as pdfium
from PIL import Image, ImageDraw, ImageFont
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "..", "tools"))
from pdfpages import copy_page_only_its_image

RUN, OUT = sys.argv[1], sys.argv[2]
for d in ("pdf/A", "pdf/B", "compare", "phone", "fonts"): os.makedirs(os.path.join(OUT, d), exist_ok=True)
FONT = (glob.glob("/usr/share/fonts/truetype/roboto/**/Roboto-Medium.ttf", recursive=True) or [None])[0]
def font(px): return ImageFont.truetype(FONT, px) if FONT else ImageFont.load_default()
VARIANTS = [("v1-table", "1 · Improved table"), ("v2-categorised", "2 · Categorised tables"),
            ("v3-cards-6", "3 · Player cards, 6 per page"), ("v3-cards-4", "3 · Player cards, 4 per page"),
            ("v4-dashboard", "4 · Contribution dashboard + table")]
MM_PER_PX_W = 297 / 1920
MM_PER_PX_H_PROD = 210 / 1080          # production: 1080 px tall stretched over 210 mm
MM_PER_PX_H_TRIAL = 210 / 1358
PHONE_CSS_PER_MM = 412 / 297           # 412 CSS px phone, A4 landscape at fit-to-width

def prod_pages(fx, title):
    led = json.load(open(os.path.join(RUN, fx, "production/baseline/ledger.json")))
    return [p["page"] for p in led if any(r["t"] == title and r["y"] < 60 for r in p["texts"])], led

def extract(src_pdf, pages, dst):
    s = pymupdf.open(src_pdf); d = pymupdf.open()
    for p in pages: copy_page_only_its_image(s, p - 1, d)
    d.save(dst, garbage=4); return dst

def render(pdf, i, w):
    doc = pdfium.PdfDocument(pdf); pg = doc[i]; pw, _ = pg.get_size()
    return pg.render(scale=w / pw).to_pil().convert("RGB")

def labelled(img, text, sub=""):
    bar = 70; out = Image.new("RGB", (img.width, img.height + bar), "white"); out.paste(img, (0, bar))
    d = ImageDraw.Draw(out); d.text((18, 16), text, fill="#0f172a", font=font(32))
    if sub: d.text((img.width - 18, 24), sub, fill="#475569", font=font(22), anchor="ra")
    return out

def side_by_side(a, b, gap=20):
    g = Image.new("RGB", (a.width + b.width + gap * 3, max(a.height, b.height) + gap * 2), "#cbd5e1")
    g.paste(a, (gap, gap)); g.paste(b, (a.width + gap * 2, gap)); return g

def stack(imgs, gap=24):
    w = max(i.width for i in imgs); h = sum(i.height for i in imgs) + gap * (len(imgs) + 1)
    g = Image.new("RGB", (w + gap * 2, h), "#cbd5e1"); y = gap
    for i in imgs: g.paste(i, (gap, y)); y += i.height + gap
    return g

def size_stats(sizes, stretched):
    hmm = MM_PER_PX_H_PROD if stretched else MM_PER_PX_H_TRIAL
    s = sorted(sizes)
    f = lambda px: {"canvas_px": px, "glyph_em_height_mm": round(px * hmm, 2), "glyph_em_width_mm": round(px * MM_PER_PX_W, 2),
                    "printed_pt_height": round(px * hmm / 25.4 * 72, 1), "phone_css_px_height": round(px * hmm * PHONE_CSS_PER_MM, 1)}
    return {"smallest": f(s[0]), "median": f(statistics.median(s)), "share_below_20px": round(sum(1 for x in s if x < 20) / len(s), 2)}

metrics = {"fixtures": {}}
for fx in ("A", "B"):
    T = os.path.join(RUN, fx, "trials"); P = os.path.join(RUN, fx, "production")
    summ = json.load(open(os.path.join(T, "summary.json")))
    light = os.path.join(P, "professional-light/full-review.pdf")
    m = {"pages": {}, "sizes": {}, "build_ms": {}, "pdf_bytes": {}, "font_load_ms": summ["fontLoadMs"]}
    # Current (production, Option C light) pages.
    cur = {}
    for key, title in [("player-breakdown", "Player Breakdown"), ("scoring-breakdown", "Scoring Breakdown"), ("swing-timeline", "Match Swing Timeline")]:
        pages, led = prod_pages(fx, title)
        cur[key] = extract(light, pages, os.path.join(OUT, "pdf", fx, f"current-{key}.pdf"))
        sizes = [float(re.search(r"(\d+)px", r["font"]).group(1)) for p in led if p["page"] in pages for r in p["texts"] if not r.get("nested")]
        m["sizes"][f"current-{key}"] = size_stats(sizes, True)
        m["pages"][f"current-{key}"] = len(pages)
        m["pdf_bytes"][f"current-{key}"] = os.path.getsize(cur[key])
    trials = {}
    for v in [x for x, _ in VARIANTS] + ["v1-table-roboto", "scoring-breakdown", "scoring-breakdown-roboto", "swing-timeline", "font-specimen"]:
        src = os.path.join(T, v, f"{v}.pdf"); dst = os.path.join(OUT, "pdf", fx, f"{v}.pdf")
        pymupdf.open(src).save(dst, garbage=4); trials[v] = dst
        sz = [x for page in json.load(open(os.path.join(T, v, "sizes.json"))) for x in page]
        if v != "font-specimen": m["sizes"][v] = size_stats(sz, False)
        m["pages"][v] = summ["variants"][v]["pages"]; m["build_ms"][v] = summ["variants"][v]["buildMs"]
        m["pdf_bytes"][v] = os.path.getsize(dst)
    # One combined file per fixture.
    order = [("font-specimen", None), ("current-player-breakdown", cur["player-breakdown"])] + [(v, trials[v]) for v, _ in VARIANTS] + \
            [("current-scoring-breakdown", cur["scoring-breakdown"]), ("scoring-breakdown", trials["scoring-breakdown"]),
             ("current-swing-timeline", cur["swing-timeline"]), ("swing-timeline", trials["swing-timeline"])]
    comb = pymupdf.open()
    for name, path in order:
        comb.insert_pdf(pymupdf.open(path or trials[name]))
    comb.save(os.path.join(OUT, "pdf", fx, f"PHASE2-TRIALS-{fx}.pdf"), garbage=4)
    m["combined_pdf_pages"] = len(comb)
    # Images.
    cur_pb = render(cur["player-breakdown"], 0, 1600)
    for v, label in VARIANTS:
        sb = side_by_side(labelled(cur_pb, "Current (Option C colours)", "Player Breakdown p.1"), labelled(render(trials[v], 0, 1600), label, "p.1"))
        sb.save(os.path.join(OUT, "compare", f"{fx}-{v}.jpg"), quality=88)
        if fx == "A":
            ph = stack([labelled(render(cur["player-breakdown"], 0, 1080), "Current"), labelled(render(trials[v], 0, 1080), label)])
            ph.save(os.path.join(OUT, "phone", f"{fx}-{v}.jpg"), quality=90)
    for key in ("scoring-breakdown", "swing-timeline"):
        sb = side_by_side(labelled(render(cur[key], 0, 1600), "Current (Option C colours)"), labelled(render(trials[key], 0, 1600), "Trial"))
        sb.save(os.path.join(OUT, "compare", f"{fx}-{key}.jpg"), quality=88)
        if fx == "A":
            stack([labelled(render(cur[key], 0, 1080), "Current"), labelled(render(trials[key], 0, 1080), "Trial")]).save(os.path.join(OUT, "phone", f"{fx}-{key}.jpg"), quality=90)
    if fx == "A":
        for i in range(2): render(trials["font-specimen"], i, 1920).save(os.path.join(OUT, "fonts", f"font-comparison-{i + 1}.png"))
        sb = side_by_side(labelled(render(trials["v1-table-roboto"], 0, 1600), "Improved table — Roboto (system font)"), labelled(render(trials["v1-table"], 0, 1600), "Improved table — Inter"))
        sb.save(os.path.join(OUT, "fonts", "roboto-vs-inter-table.jpg"), quality=88)
        # Phone close-up: what a 412-CSS-px screen shows at fit-to-width, top-left 60% of the width, ×2 zoom.
        for name, pdf in [("current", cur["player-breakdown"]), ("v1-table", trials["v1-table"]), ("v3-cards-6", trials["v3-cards-6"])]:
            im = render(pdf, 0, 1080); im.crop((0, 0, 650, 460)).save(os.path.join(OUT, "phone", f"A-closeup-{name}.png"))
    # Memory: canvases alive for the Player Breakdown section (production keeps every page canvas until added).
    m["canvas_mb_per_page"] = {"current_1920x1080": round(1920 * 1080 * 4 / 1e6, 1), "trial_1920x1358": round(1920 * 1358 * 4 / 1e6, 1)}
    metrics["fixtures"][fx] = m
metrics["font_metrics"] = json.load(open(os.path.join(RUN, "A", "trials", "font-metrics.json")))
metrics["font_files_bytes"] = {os.path.basename(f): os.path.getsize(f) for f in sorted(glob.glob(os.path.join(HERE, "..", "fonts", "*.woff2")))}
metrics["integrity"] = json.load(open(os.path.join(RUN, "integrity.json")))
json.dump(metrics, open(os.path.join(OUT, "metrics.json"), "w"), indent=1)
for fx, m in metrics["fixtures"].items():
    print(fx, "pages", m["pages"])
    for k, v in m["sizes"].items(): print("   ", k, "smallest", v["smallest"]["canvas_px"], v["smallest"]["glyph_em_height_mm"], "mm /", v["smallest"]["phone_css_px_height"], "css | median", v["median"]["canvas_px"], v["median"]["glyph_em_height_mm"], "mm | <20px", v["share_below_20px"])
