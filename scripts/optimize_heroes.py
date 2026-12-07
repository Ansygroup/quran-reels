#!/usr/bin/env python3
"""صور المقالات: نسخة ٨٠٠px للـsrcset + إعادة ضغط اللي فوق ٣٠٠KB.

- يقرأ كل صفحة مقال فيها hero في /img/articles/<slug>.jpg
- يعمل <slug>-800.jpg (عرض ٨٠٠، جودة ٨٢، progressive)
- لو الأصل > ٣٠٠KB يعيد ضغطه بنفس العرض ١٦٠٠ وجودة ٨٢
- يضيف srcset+sizes لعنصر الـhero (idempotent)
"""
import json
import os
import re
import sys

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PUB = os.path.join(ROOT, "public")
IMG = os.path.join(PUB, "img", "articles")
MAX_KB = 300
SMALL_W = 800

HERO_RE = re.compile(r'<img src="/img/articles/([a-z0-9\-]+)\.jpg"([^>]*)>')
SRCSET_RE = re.compile(r'srcset="[^"]*"')


def pages():
    out = []
    for base in (os.path.join(PUB, "articles"), os.path.join(PUB, "en", "articles")):
        if not os.path.isdir(base):
            continue
        for d in sorted(os.listdir(base)):
            f = os.path.join(base, d, "index.html")
            if os.path.isfile(f):
                out.append(f)
    return out


def make_small(slug):
    src = os.path.join(IMG, slug + ".jpg")
    dst = os.path.join(IMG, slug + "-800.jpg")
    if not os.path.isfile(src):
        return None
    if os.path.isfile(dst) and os.path.getmtime(dst) >= os.path.getmtime(src):
        return dst
    with Image.open(src) as im:
        im = im.convert("RGB")
        w, h = im.size
        if w > SMALL_W:
            im = im.resize((SMALL_W, round(h * SMALL_W / w)), Image.LANCZOS)
        im.save(dst, "JPEG", quality=82, optimize=True, progressive=True)
    return dst


def shrink_original(slug):
    src = os.path.join(IMG, slug + ".jpg")
    if not os.path.isfile(src):
        return 0, 0
    before = os.path.getsize(src)
    if before <= MAX_KB * 1024:
        return before, before
    with Image.open(src) as im:
        im = im.convert("RGB")
        w, h = im.size
        for width in sorted({min(w, 1600), 1400, 1200}, reverse=True):
            base = im.resize((width, round(h * width / w)), Image.LANCZOS) if width != w else im
            for q in (82, 76):
                tmp = src + ".tmp.jpg"
                base.save(tmp, "JPEG", quality=q, optimize=True, progressive=True)
                size = os.path.getsize(tmp)
                if size < before and (size <= MAX_KB * 1024 or width == 1200):
                    os.replace(tmp, src)
                    return before, size
                os.remove(tmp)
    return before, before  # مفيش مكسب — الأصل بيفضل زي ما هو، مفيش إعادة ترميز بتكبّر الملف


def main():
    report = []
    for f in pages():
        html = open(f, encoding="utf-8").read()
        m = HERO_RE.search(html)
        if not m:
            continue
        slug, rest = m.group(1), m.group(2)
        b_before, b_after = shrink_original(slug)
        small = make_small(slug)
        if not small:
            continue
        if not SRCSET_RE.search(rest):
            new_rest = rest + f' srcset="/img/articles/{slug}-800.jpg {SMALL_W}w, /img/articles/{slug}.jpg 1600w" sizes="(max-width: 760px) 100vw, 1600px"'
            html = html[: m.start()] + f'<img src="/img/articles/{slug}.jpg"{new_rest}>' + html[m.end():]
            open(f, "w", encoding="utf-8").write(html)
        report.append({
            "slug": slug,
            "page": os.path.relpath(f, PUB),
            "orig_kb": round(b_after / 1024),
            "orig_kb_before": round(b_before / 1024),
            "small_kb": round(os.path.getsize(small) / 1024),
        })
    print(json.dumps(report, ensure_ascii=False))


if __name__ == "__main__":
    main()
