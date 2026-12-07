import json
import os
import sys

sys.path.insert(0, "/tmp/qr/scripts")
import md2json  # noqa: E402

SRC = "/downloads/links40"
CUR = "/tmp/qr/content/articles"
out = []
for f in sorted(os.listdir(SRC)):
    if not f.endswith(".md"):
        continue
    slug = f[:-3]
    meta, dek, blocks, faq, refs = md2json.parse(os.path.join(SRC, f))
    old = json.load(open(os.path.join(CUR, slug + ".json"), encoding="utf-8"))
    if json.dumps(blocks, sort_keys=True, ensure_ascii=False) != json.dumps(old.get("blocks"), sort_keys=True, ensure_ascii=False):
        out.append(slug)
open("/tmp/changed.txt", "w").write("\n".join(out) + "\n")
print(len(out), "slugs ->", "/tmp/changed.txt")
