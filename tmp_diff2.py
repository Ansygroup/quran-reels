import json
import os
import re
import sys
import urllib.request
from collections import Counter

sys.path.insert(0, "/tmp/qr/scripts")
import md2json  # noqa: E402

SRC = "/downloads/seo75"
CUR = "/tmp/qr/content/articles"
changed = {"meta": [], "blocks": [], "same": []}
for f in sorted(os.listdir(SRC)):
    if not f.endswith(".md"):
        continue
    slug = f[:-3]
    meta, dek, blocks, faq, refs = md2json.parse(os.path.join(SRC, f))
    old = json.load(open(os.path.join(CUR, slug + ".json"), encoding="utf-8"))
    bch = json.dumps(blocks, sort_keys=True, ensure_ascii=False) != json.dumps(old.get("blocks"), sort_keys=True, ensure_ascii=False)
    mch = []
    for k in ("title", "h1", "desc"):
        if (meta.get(k) or "") != (old.get(k) or ""):
            mch.append(k)
    if bch:
        changed["blocks"].append(slug)
    if mch:
        changed["meta"].append((slug, mch))
    if not bch and not mch:
        changed["same"].append(slug)

print("blocks changed:", len(changed["blocks"]))
print("meta changed:", len(changed["meta"]))
for s, k in changed["meta"]:
    print("   ", s, k)
print("same:", len(changed["same"]), changed["same"][:20])

# sample a title change old -> new
for s, k in changed["meta"][:3]:
    old = json.load(open(os.path.join(CUR, s + ".json"), encoding="utf-8"))
    meta = md2json.parse(os.path.join(SRC, s + ".md"))[0]
    print("OLD", s, "|", old.get("title"), "|", old.get("desc"))
    print("NEW", s, "|", meta.get("title"), "|", meta.get("desc"))

# live sitemap
try:
    html = urllib.request.urlopen(urllib.request.Request(
        "https://quranreels.chatora.us.ci/sitemap.xml?cb=%d" % 991,
        headers={"User-Agent": "x", "Cache-Control": "no-cache"}), timeout=30).read().decode()
    urls = re.findall(r"<loc>([^<]+)</loc>", html)
    print("LIVE sitemap urls:", len(urls))
    c = Counter()
    for u in urls:
        p = u.replace("https://quranreels.chatora.us.ci", "")
        if p.startswith("/articles/"):
            c["/articles/"] += 1
        elif p.startswith("/en/articles/"):
            c["/en/articles/"] += 1
        else:
            c[p.split("/")[1] if p.count("/") > 1 else p] += 1
    print("breakdown:", c.most_common(20))
except Exception as e:
    print("sitemap err", e)
