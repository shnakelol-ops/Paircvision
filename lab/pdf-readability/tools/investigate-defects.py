"""investigate-defects.py — Checkpoint A evidence (EXPERIMENT tooling).

    python3 investigate-defects.py <trialsDir> <outDir>

Uses the BASELINE export (the production renderer, unchanged) of the full fixture:
  <trialsDir>/full/baseline/{full-review.pdf, pages/pNN.png, strokes.json, ledger.json}

Writes <outDir>/evidence/:
  lines-pNN.png            lossless page, brightness ×8 (what a bright laptop panel
                           reveals), every straight line the renderer drew overlaid in
                           magenta with its colour/alpha — the "box lines"
  engines-pNN.png          the same region rendered by PDFium (Edge/Chrome), MuPDF and
                           Poppler at 110 dpi, plus PDFium tiled 256px (viewer-style)
  chroma-closeup.png       blue / coloured text: lossless canvas vs the embedded JPEG
                           (4:2:0 chroma subsampling), 6× nearest-neighbour
  stretch.png              canvas glyphs vs the same glyphs in the PDF page (1920×1080
                           drawn onto 297×210 mm: 1.257× vertical stretch)
  findings.json            the measurements quoted in the report
"""
import io, json, os, sys, subprocess, glob, ctypes, warnings
warnings.filterwarnings("ignore")
import numpy as np
from PIL import Image, ImageDraw, ImageFont
import pymupdf, pypdfium2 as pdfium, pypdfium2.raw as R
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from pdfpages import drawn_image_xref

TR, OUT = sys.argv[1], sys.argv[2]
B = os.path.join(TR, "full", "baseline")
EV = os.path.join(OUT, "evidence"); os.makedirs(EV, exist_ok=True)
PDF = os.path.join(B, "full-review.pdf")
strokes = json.load(open(os.path.join(B, "strokes.json")))
ledger = json.load(open(os.path.join(B, "ledger.json")))
FONT = (glob.glob("/usr/share/fonts/truetype/roboto/**/Roboto-Medium.ttf", recursive=True) or [None])[0]
def font(px): return ImageFont.truetype(FONT, px) if FONT else ImageFont.load_default()
doc = pymupdf.open(PDF)
findings = {}

def find_page(test):
    for p in ledger:
        if any(test(r["t"]) and r["y"] < 330 for r in p["texts"]): return p["page"]
PAGES = {"Match Overview": find_page(lambda t: "Match Summary" in t),
         "Part 1 chapter": find_page(lambda t: "PART 1 — MATCH FACTS" in t),
         "Scoring Breakdown": find_page(lambda t: "Scoring Breakdown" in t),
         "Match Swing Timeline": find_page(lambda t: "Match Swing Timeline" in t),
         "Player Breakdown": find_page(lambda t: "Player Breakdown" in t)}
findings["pages"] = PAGES

# ── 1. lines actually drawn ───────────────────────────────────────────────────
def parse_alpha(style):
    import re
    m = re.match(r"rgba\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+\s*,\s*([\d.]+)\)", style)
    return float(m.group(1)) if m else 1.0
line_summary = {}
for name, pno in PAGES.items():
    png = np.asarray(Image.open(os.path.join(B, "pages", f"p{pno:02d}.png")).convert("RGB")).astype(int)
    boost = Image.fromarray(np.clip((png - 12) * 8, 0, 255).astype(np.uint8))
    d = ImageDraw.Draw(boost)
    L = strokes[pno - 1]["lines"]
    for l in L:
        d.line([(l["x0"], l["y0"]), (l["x1"], l["y1"])], fill=(255, 0, 255), width=3)
    d.rectangle([0, 1040, 1920, 1080], fill=(255, 255, 255))
    d.text((12, 1046), f"{name}: brightness ×8 of the lossless page; magenta = the {len(L)} straight lines ≥60px the renderer drew", fill=(15, 23, 42), font=font(24))
    boost.resize((1440, 810), Image.LANCZOS).save(os.path.join(EV, f"lines-p{pno:02d}.png"), optimize=True)
    eff = [parse_alpha(l["style"]) * l.get("ga", 1) for l in L]
    line_summary[name] = {"lines": len(L), "max_effective_alpha": round(max(eff), 3) if eff else None,
                          "styles": sorted({f'{l["how"]} {l["orient"]} {l["style"]} w{round(l["w"], 2)}' for l in L})}
    # Row-tint panels (alpha < 0.05) — the "boxes": count distinct faint fills in the ledger is not
    # possible from strokes; measure them from pixels: fraction of page that is neither page navy nor text.
    navy = (png == [13, 17, 23]).all(axis=2)
    near = (np.abs(png - [13, 17, 23]).max(axis=2) <= 12) & ~navy
    line_summary[name]["page_area_in_faint_tints_pct"] = round(100 * near.mean(), 1)
findings["drawn_lines"] = line_summary

# ── 2. engines ────────────────────────────────────────────────────────────────
def pdfium_tiled(page, W, H, T=256):
    full = np.zeros((H, W, 3), np.uint8)
    for ty in range(0, H, T):
        for tx in range(0, W, T):
            bm = R.FPDFBitmap_Create(T, T, 0); R.FPDFBitmap_FillRect(bm, 0, 0, T, T, 0xFFFFFFFF)
            R.FPDF_RenderPageBitmap(bm, page.raw, -tx, -ty, W, H, 0, R.FPDF_ANNOT)
            buf = R.FPDFBitmap_GetBuffer(bm); st = R.FPDFBitmap_GetStride(bm)
            a = np.ctypeslib.as_array(ctypes.cast(buf, ctypes.POINTER(ctypes.c_ubyte)), shape=(T * st,)).reshape(T, st)[:, :T * 4].reshape(T, T, 4)[..., [2, 1, 0]]
            h, w = min(T, H - ty), min(T, W - tx); full[ty:ty + h, tx:tx + w] = a[:h, :w]
            R.FPDFBitmap_Destroy(bm)
    return full
pdoc = pdfium.PdfDocument(PDF)
eng = {}
for name in ("Match Swing Timeline", "Part 1 chapter"):
    pno = PAGES[name]; dpi = 110
    pg = pdoc[pno - 1]; pw, ph = pg.get_size(); W, H = round(pw * dpi / 72), round(ph * dpi / 72)
    # Reference and tiled renders use the same raw PDFium call; only the tiling differs.
    renders = {"PDFium (Edge / Chrome engine)": pdfium_tiled(pg, W, H, T=max(W, H)),
               "PDFium tiled 256px": pdfium_tiled(pg, W, H)}
    pm = doc[pno - 1].get_pixmap(dpi=dpi); renders["MuPDF"] = np.asarray(Image.frombytes("RGB", (pm.width, pm.height), pm.samples))[:H, :W]
    subprocess.run(["pdftoppm", "-r", str(dpi), "-f", str(pno), "-l", str(pno), "-png", PDF, "/tmp/_inv_pop"], check=True)
    f = sorted(glob.glob("/tmp/_inv_pop*.png"))[-1]; renders["Poppler"] = np.asarray(Image.open(f).convert("RGB"))[:H, :W]
    for g in glob.glob("/tmp/_inv_pop*.png"): os.remove(g)
    ref = renders["PDFium (Edge / Chrome engine)"].astype(int)
    eng[name] = {k: {"max_diff_vs_pdfium": int(np.abs(v.astype(int)[:ref.shape[0], :ref.shape[1]] - ref[:v.shape[0], :v.shape[1]]).max()),
                     "mean_diff_vs_pdfium": round(float(np.abs(v.astype(int)[:ref.shape[0], :ref.shape[1]] - ref[:v.shape[0], :v.shape[1]]).mean()), 2)} for k, v in renders.items()}
    # Evidence panel: same top-left region, brightness ×6 so faint lines show in every engine.
    cells = []
    for k, v in renders.items():
        crop = v[0:360, 0:640].astype(int)
        im = Image.fromarray(np.clip((crop - 10) * 6, 0, 255).astype(np.uint8)).resize((960, 540), Image.NEAREST)
        canvas = Image.new("RGB", (960, 590), "white"); canvas.paste(im, (0, 50))
        ImageDraw.Draw(canvas).text((10, 12), f"{k} · 110 dpi · brightness ×6", fill=(15, 23, 42), font=font(24))
        cells.append(canvas)
    sheet = Image.new("RGB", (1940, 1200), "#cbd5e1")
    for i, c in enumerate(cells): sheet.paste(c, (10 + (i % 2) * 970, 10 + (i // 2) * 595))
    sheet.save(os.path.join(EV, f"engines-p{pno:02d}.png"), optimize=True)
findings["engines"] = eng

# ── 3. JPEG chroma subsampling on coloured text ───────────────────────────────
pno = PAGES["Part 1 chapter"]
xref, _ = drawn_image_xref(doc, pno - 1)
raw = doc.xref_stream_raw(xref)
jim = Image.open(io.BytesIO(raw))
from PIL import JpegImagePlugin
findings["jpeg"] = {"quality_call": "canvas.toDataURL('image/jpeg', 0.88)", "subsampling": {0: "4:4:4", 1: "4:2:2", 2: "4:2:0"}.get(JpegImagePlugin.get_sampling(jim), "?"),
                    "pixels": list(jim.size), "page_mm": [297, 210],
                    "ppi_x": round(1920 / (297 / 25.4), 1), "ppi_y": round(1080 / (210 / 25.4), 1)}
png = Image.open(os.path.join(B, "pages", f"p{pno:02d}.png")).convert("RGB")
jpg = jim.convert("RGB")
# The blue "What happened?" subtitle and the blue CHAPTER label.
rec = next(r for r in ledger[pno - 1]["texts"] if r["t"].startswith("What happened"))
x0, y0 = int(rec["x"]) - 6, int(rec["y"]) - 30
box = (x0, y0, x0 + 230, y0 + 56)
a = png.crop(box).resize((230 * 6, 56 * 6), Image.NEAREST); b = jpg.crop(box).resize((230 * 6, 56 * 6), Image.NEAREST)
# Same crop of white text for comparison (the title), to show luminance survives, chroma does not.
rec2 = next(r for r in ledger[pno - 1]["texts"] if r["t"].startswith("PART 1"))
x2, y2 = int(rec2["x"]) - 6, int(rec2["y"]) - 40
box2 = (x2, y2, x2 + 230, y2 + 56)
c = png.crop(box2).resize((230 * 6, 56 * 6), Image.NEAREST); d = jpg.crop(box2).resize((230 * 6, 56 * 6), Image.NEAREST)
sheet = Image.new("RGB", (230 * 6 * 2 + 30, 56 * 6 * 2 + 140), "white")
dr = ImageDraw.Draw(sheet)
for (im, x, y, t) in [(a, 10, 50, "Blue text — lossless canvas"), (b, 230 * 6 + 20, 50, "Blue text — JPEG in the PDF (4:2:0, q0.88)"),
                      (c, 10, 56 * 6 + 120, "White text — lossless canvas"), (d, 230 * 6 + 20, 56 * 6 + 120, "White text — JPEG in the PDF")]:
    sheet.paste(im, (x, y)); dr.text((x, y - 36), t, fill=(15, 23, 42), font=font(26))
sheet.save(os.path.join(EV, "chroma-closeup.png"), optimize=True)
pa, ja = np.asarray(png).astype(int), np.asarray(jpg).astype(int)
def ycc(a):
    a = a.astype(float)
    y = 0.299 * a[..., 0] + 0.587 * a[..., 1] + 0.114 * a[..., 2]
    cb = 128 - 0.168736 * a[..., 0] - 0.331264 * a[..., 1] + 0.5 * a[..., 2]
    cr = 128 + 0.5 * a[..., 0] - 0.418688 * a[..., 1] - 0.081312 * a[..., 2]
    return y, cb, cr
def err(bx):
    P = pa[bx[1]:bx[3], bx[0]:bx[2]]; J = ja[bx[1]:bx[3], bx[0]:bx[2]]
    (py, pcb, pcr), (jy, jcb, jcr) = ycc(P), ycc(J)
    ink = np.abs(py - py.min()) > 20  # pixels that carry the glyphs
    return {"luma_error_on_ink": round(float(np.abs(py - jy)[ink].mean()), 2),
            "chroma_error_on_ink": round(float((np.abs(pcb - jcb) + np.abs(pcr - jcr))[ink].mean() / 2), 2),
            "chroma_signal_on_ink": round(float((np.abs(pcb - 128) + np.abs(pcr - 128))[ink].mean() / 2), 2)}
findings["jpeg"]["blue_text"] = err(box)
findings["jpeg"]["white_text"] = err(box2)

# ── 4. stretch ────────────────────────────────────────────────────────────────
pno = PAGES["Match Overview"]
canvas = Image.open(os.path.join(B, "pages", f"p{pno:02d}.png")).convert("RGB")
W = 1920; H = round(W * 210 / 297)
page = pdoc[pno - 1].render(scale=W / pdoc[pno - 1].get_size()[0]).to_pil().convert("RGB")
c1 = canvas.crop((0, 0, 520, 120)).resize((1040, 240), Image.NEAREST)
c2 = page.crop((0, 0, 520, round(120 * H / 1080))).resize((1040, round(240 * H / 1080)), Image.NEAREST)
sheet = Image.new("RGB", (1040 * 2 + 30, max(c1.height, c2.height) + 60), "white")
sheet.paste(c1, (10, 50)); sheet.paste(c2, (1050, 50)); dr = ImageDraw.Draw(sheet)
dr.text((10, 12), "Canvas as drawn (1920×1080, 16:9)", fill=(15, 23, 42), font=font(26))
dr.text((1050, 12), "Same glyphs in the A4 PDF page (stretched 1.257× vertically)", fill=(15, 23, 42), font=font(26))
sheet.save(os.path.join(EV, "stretch.png"), optimize=True)
findings["stretch"] = {"canvas_aspect": round(1920 / 1080, 3), "page_aspect": round(297 / 210, 3),
                       "vertical_stretch_vs_horizontal": round((1920 / 1080) / (297 / 210), 3),
                       "pdf_image_matrix": "841.89 0 0 595.2756 0 0.0044 cm (full page, non-uniform)"}

json.dump(findings, open(os.path.join(EV, "findings.json"), "w"), indent=1)
print(json.dumps(findings, indent=1)[:3000])
