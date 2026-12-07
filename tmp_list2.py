import json
import os
import sys

sys.path.insert(0, "/tmp/qr/scripts")
import md2json  # noqa: E402

SRC = "/downloads/seo75"
CUR = "/tmp/qr/content/articles"
out = []
for f in sorted(os.listdir(SRC)):
    if not f.endswith(".md"):
        continue
    slug = f[:-3]
    meta = md2json.parse(os.path.join(SRC, f))[0]
    old = json.load(open(os.path.join(CUR, slug + ".json"), encoding="utf-8"))
    if any((meta.get(k) or "") != (old.get(k) or "") for k in ("title", "h1", "desc")):
        out.append(slug)
open("/tmp/changed2.txt", "w").write("\n".join(out) + "\n")
print(len(out), "meta-changed slugs")

# which arabic articles did NOT change title
ar = []
for f in sorted(os.listdir(SRC)):
    if not f.endswith(".md"):
        continue
    slug = f[:-3]
    old = json.load(open(os.path.join(CUR, slug + ".json"), encoding="utf-8"))
    if (old.get("lang") or "") == "ar":
        ar.append(slug)
print("ar count:", len(ar))
print("ar unchanged:", [s for s in ar if s not in out])
print("en changed:", [s for s in out if s not in ar])
