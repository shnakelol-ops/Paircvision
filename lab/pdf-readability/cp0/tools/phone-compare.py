#!/usr/bin/env python3
"""phone-compare.py — landscape vs portrait pages at real phone widths (EXPERIMENT).

  python3 phone-compare.py <outDir> <name>=<landscape.png>,<portrait.png> ...

Four phone screens per comparison, drawn at 2 device px per CSS px (view at 100 %):
  A  landscape page, phone upright   (390 CSS wide: 1920 px page → scale 0.203)
  B  landscape page, phone sideways  (844 CSS wide: scale 0.440, first screen of 340 CSS)
  C  portrait page,  phone upright   (390 CSS wide: 1358 px page → scale 0.287, screen 664 CSS)
  D  portrait page,  phone sideways  (844 CSS wide: scale 0.622, first screen of 340 CSS)
"""
import sys, os
from PIL import Image, ImageDraw, ImageFont
out = sys.argv[1]; os.makedirs(out, exist_ok=True)
DPR = 2
FONT = "/usr/share/fonts/opentype/inter/Inter-SemiBold.otf"
f = lambda n: ImageFont.truetype(FONT, n) if os.path.exists(FONT) else ImageFont.load_default()

def screen(img, css_w, css_h):
    W, H = css_w * DPR, css_h * DPR
    scr = Image.new("RGB", (W, H), "#e5e7eb")
    s = W / img.width
    page = img.resize((W, round(img.height * s)), Image.LANCZOS)
    scr.paste(page.crop((0, 0, W, min(page.height, H))), (0, 0))
    pad, r = 12 * DPR, 30 * DPR
    c = Image.new("RGB", (W + 2 * pad, H + 2 * pad), "#1f2937"); c.paste(scr, (pad, pad))
    m = Image.new("L", c.size, 0); ImageDraw.Draw(m).rounded_rectangle((0, 0, *c.size), r, fill=255)
    bg = Image.new("RGB", c.size, "#ffffff"); bg.paste(c, (0, 0), m)
    return bg, s / DPR   # css scale

for arg in sys.argv[2:]:
    name, pair = arg.split("=", 1)
    lp, pp = pair.split(",")
    L, P = Image.open(lp).convert("RGB"), Image.open(pp).convert("RGB")
    shots = [
        ("A  Landscape page · phone upright", *screen(L, 390, 664)),
        ("C  Portrait page · phone upright", *screen(P, 390, 664)),
        ("B  Landscape page · phone sideways", *screen(L, 844, 340)),
        ("D  Portrait page · phone sideways", *screen(P, 844, 340)),
    ]
    gap, cap = 40 * DPR, 30 * DPR
    top_w = shots[0][1].width + gap + shots[1][1].width
    W = max(top_w, shots[2][1].width) + 2 * gap
    H = gap + cap + shots[0][1].height + gap + cap + shots[2][1].height + gap + cap + shots[3][1].height + gap
    canvas = Image.new("RGB", (W, H), "#ffffff"); d = ImageDraw.Draw(canvas)
    def put(item, x, y):
        label, im, s = item
        px28 = 28 * s * (1358 / 950 if "Portrait" in label else 1)
        d.text((x, y), f"{label}  —  smallest text ≈ {px28:.1f} CSS px", fill="#0f172a", font=f(14 * DPR))
        canvas.paste(im, (x, y + cap)); return y + cap + im.height + gap
    y = gap
    put(shots[0], gap, y); y = put(shots[1], gap + shots[0][1].width + gap, y)
    y = put(shots[2], gap, y); put(shots[3], gap, y)
    canvas.save(os.path.join(out, f"compare-{name}.jpg"), quality=86)
    print(name, canvas.size)
