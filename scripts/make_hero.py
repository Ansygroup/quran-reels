#!/usr/bin/env python3
"""make_hero.py — يولّد صورة هيرو هندسية بألوان الموقع + عنوان المقال بخط عربي.

مفيش صور من النت ومفيش إعادة استخدام: كل صورة بتتولّد من الـslug نفسه (بذرة ثابتة)
فالشكل بيتغيّر بين المقالات وبيبقى ثابت لنفس المقال.

التشغيل:
  python3 scripts/make_hero.py <slug> "<العنوان>" [<kicker>]
يكتب: public/img/articles/<slug>.jpg (1600×900) و<slug>-800.jpg
"""
import hashlib
import math
import os
import sys

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(ROOT, "public", "img", "articles")
FONT_DIR = "/usr/share/fonts/truetype/noto"
W, H = 1600, 900
BG_TOP = (4, 16, 12)
BG_BOTTOM = (10, 40, 28)
GOLD = (230, 196, 106)
CREAM = (243, 234, 214)
GREEN_LINE = (38, 92, 70)


def seed_of(text):
    return int(hashlib.sha256(text.encode("utf-8")).hexdigest()[:8], 16)


def gradient():
    img = Image.new("RGB", (W, H), BG_TOP)
    d = ImageDraw.Draw(img)
    for y in range(H):
        t = y / (H - 1)
        c = tuple(int(BG_TOP[i] + (BG_BOTTOM[i] - BG_TOP[i]) * t) for i in range(3))
        d.line([(0, y), (W, y)], fill=c)
    return img


def geometric_layer(seed):
    """شبكة نجوم ثمانية + مربعات متبادلة، خطوط ذهبية رقيقة."""
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    step = 190 + (seed % 3) * 22
    off_x = (seed % 97) - 48
    off_y = ((seed >> 7) % 97) - 48
    rot = (seed % 23) - 11
    for gy in range(-1, H // step + 2):
        for gx in range(-1, W // step + 2):
            cx = gx * step + off_x
            cy = gy * step + off_y
            r = step * 0.46
            for k in range(8):
                a1 = math.radians(rot + k * 45)
                a2 = math.radians(rot + (k + 1) * 45)
                a3 = math.radians(rot + (k + 2) * 45)
                d.line(
                    [(cx + r * math.cos(a1), cy + r * math.sin(a1)),
                     (cx + r * math.cos(a2), cy + r * math.sin(a2))],
                    fill=GOLD + (16,), width=2)
                d.line(
                    [(cx + r * math.cos(a1), cy + r * math.sin(a1)),
                     (cx + r * math.cos(a3), cy + r * math.sin(a3))],
                    fill=GOLD + (10,), width=1)
            sq = r * 0.62
            d.rectangle([cx - sq, cy - sq, cx + sq, cy + sq], outline=GOLD + (12,), width=1)
    return layer


def glow(seed):
    layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    cx = W * (0.3 + (seed % 40) / 100.0)
    cy = H * (0.25 + ((seed >> 5) % 40) / 100.0)
    for r in range(520, 40, -40):
        alpha = int(3 + (520 - r) / 26)
        d.ellipse([cx - r, cy - r * 0.7, cx + r, cy + r * 0.7], fill=GREEN_LINE + (alpha,))
    return layer.filter(ImageFilter.GaussianBlur(60))


def fit_font(text, max_w, start, minimum, path):
    size = start
    while size > minimum:
        f = ImageFont.truetype(path, size)
        if f.getlength(text, direction="rtl", language="ar") <= max_w:
            return f
        size -= 6
    return ImageFont.truetype(path, minimum)


def wrap(text, font, max_w):
    words = text.split()
    lines, cur = [], ""
    for w in words:
        trial = (cur + " " + w).strip()
        if font.getlength(trial, direction="rtl", language="ar") <= max_w:
            cur = trial
        else:
            if cur:
                lines.append(cur)
            cur = w
    if cur:
        lines.append(cur)
    return lines


def build(slug, title, kicker, width, height, og=False):
    """يرسم الغلاف. og=True ينتج صورة المشاركة الاجتماعية ١٢٠٠×٦٣٠ بنفس التصميم."""
    global W, H
    W, H = width, height
    seed = seed_of(slug)

    img = gradient()
    img = Image.alpha_composite(img.convert("RGBA"), geometric_layer(seed))
    img = Image.alpha_composite(img, glow(seed))
    d = ImageDraw.Draw(img)

    pad = max(18, int(W * 0.0225))
    d.rectangle([pad, pad, W - pad, H - pad], outline=GOLD + (110,), width=2)

    ksize = 34 if not og else 26
    kfont = ImageFont.truetype(os.path.join(FONT_DIR, "NotoSansArabic-Medium.ttf"), ksize)
    d.text((W / 2, H * 0.167), kicker, font=kfont, fill=GOLD + (235,), direction="rtl", language="ar", anchor="mm")

    max_w = W - (360 if not og else 220)
    max_size, min_size = (108, 54) if not og else (76, 40)
    title_font = fit_font(title, max_w, max_size, min_size, os.path.join(FONT_DIR, "NotoSansArabic-Bold.ttf"))
    lines = wrap(title, title_font, max_w + 20)
    if len(lines) > (4 if not og else 3):
        title_font = fit_font(title, max_w + 60, max_size - 24, min_size - 10, os.path.join(FONT_DIR, "NotoSansArabic-Bold.ttf"))
        lines = wrap(title, title_font, max_w + 60)
    line_h = int(title_font.size * 1.42)
    total = line_h * len(lines)
    y = (H - total) / 2 + (20 if not og else 12)
    for ln in lines:
        d.text((W / 2, y + line_h / 2), ln, font=title_font, fill=CREAM + (255,), direction="rtl", language="ar", anchor="mm")
        y += line_h

    rule_w = 190 if not og else 140
    ry = y + 24
    d.line([(W / 2 - rule_w / 2, ry), (W / 2 + rule_w / 2, ry)], fill=GOLD + (220,), width=3)

    os.makedirs(OUT_DIR, exist_ok=True)
    if og:
        out = os.path.join(OUT_DIR, slug + "-og.jpg")
        img.convert("RGB").save(out, "JPEG", quality=88, optimize=True)
        return out
    full = os.path.join(OUT_DIR, slug + ".jpg")
    img.convert("RGB").save(full, "JPEG", quality=88, optimize=True)
    small = os.path.join(OUT_DIR, slug + "-800.jpg")
    img.convert("RGB").resize((800, 450), Image.LANCZOS).save(small, "JPEG", quality=86, optimize=True)
    og = build(slug, title, kicker, 1200, 630, og=True)
    return full, small, og


def main():
    if len(sys.argv) < 3:
        print('usage: make_hero.py <slug> "<title>" [kicker]')
        raise SystemExit(2)
    slug, title = sys.argv[1], sys.argv[2]
    kicker = sys.argv[3] if len(sys.argv) > 3 else "قرآن ريلز"
    for out in build(slug, title, kicker, 1600, 900):
        print(out)


if __name__ == "__main__":
    main()
