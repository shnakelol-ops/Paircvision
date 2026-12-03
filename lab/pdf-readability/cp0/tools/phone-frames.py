#!/usr/bin/env python3
"""phone-frames.py — show pages at the size a phone displays them (EXPERIMENT).

  python3 phone-frames.py <outDir> <name>=<page.png> ...

A 1920 px page fitted to a phone's width: portrait 390 CSS px (scale 0.203), sideways 844 CSS px
(scale 0.44). Images are drawn at 2 device px per CSS px, inside a plain phone outline, so a viewer
at 100 % sees what a coach sees. Portrait shows the whole page; sideways shows the first screen
(the visible height of a sideways phone is about 340 CSS px after browser/WhatsApp chrome).
"""
import sys, os
from PIL import Image, ImageDraw
out = sys.argv[1]; os.makedirs(out, exist_ok=True)
DPR = 2
def frame(img, css_w, css_h, path):
    pad, r = 14 * DPR, 36 * DPR
    W, H = css_w * DPR, css_h * DPR
    canvas = Image.new("RGB", (W + 2 * pad, H + 2 * pad), "#1f2937")
    screen = Image.new("RGB", (W, H), "#e5e7eb")
    s = W / img.width
    page = img.resize((W, round(img.height * s)), Image.LANCZOS)
    y = 24 * DPR if page.height < H else 0
    screen.paste(page.crop((0, 0, W, min(page.height, H - y))), (0, y))
    canvas.paste(screen, (pad, pad))
    mask = Image.new("L", canvas.size, 0); ImageDraw.Draw(mask).rounded_rectangle((0, 0, *canvas.size), r, fill=255)
    bg = Image.new("RGB", canvas.size, "#ffffff"); bg.paste(canvas, (0, 0), mask)
    bg.save(path, quality=88)
for arg in sys.argv[2:]:
    name, png = arg.split("=", 1)
    img = Image.open(png).convert("RGB")
    frame(img, 390, 300, os.path.join(out, f"phone-portrait-{name}.jpg"))    # page area of a portrait phone (whole page fits in 198 CSS px height)
    frame(img, 844, 340, os.path.join(out, f"phone-sideways-{name}.jpg"))
