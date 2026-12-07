import json
import os
import sys

sys.path.insert(0, "/tmp/qr/scripts")
import md2json  # noqa: E402

SRC = "/downloads/links40"
CUR = "/tmp/qr/content/articles"

changed, same, missing = [], [], []
for f in sorted(os.listdir(SRC)):
    if not f.endswith(".md"):
        continue
    slug = f[:-3]
    meta, dek, blocks, faq, refs = md2json.parse(os.path.join(SRC, f))
    path = os.path.join(CUR, slug + ".json")
    if not os.path.exists(path):
        missing.append(slug)
        continue
    old = json.load(open(path, encoding="utf-8"))
    diff = []
    if json.dumps(blocks, sort_keys=True, ensure_ascii=False) != json.dumps(old.get("blocks"), sort_keys=True, ensure_ascii=False):
        diff.append("blocks")
    if json.dumps(faq, sort_keys=True, ensure_ascii=False) != json.dumps(old.get("faq"), sort_keys=True, ensure_ascii=False):
        diff.append("faq")
    if json.dumps(refs, sort_keys=True, ensure_ascii=False) != json.dumps(old.get("refs"), sort_keys=True, ensure_ascii=False):
        diff.append("refs")
    if (dek or "") != (old.get("dek") or ""):
        diff.append("dek")
    for k in ("title", "h1", "desc"):
        if (meta.get(k) or "") != (old.get(k) or ""):
            diff.append(k)
    (changed if diff else same).append((slug, diff))

print("changed:", len(changed))
for s, d in changed:
    print("  ", s, ",".join(d))
print("same:", len(same))
print("missing json:", missing)
