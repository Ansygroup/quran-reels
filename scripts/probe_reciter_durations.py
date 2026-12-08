#!/usr/bin/env python3
"""يقيس مدد ملفات التلاوة الفعلية للقارئ المرخّص ويكتبها في content/reciter-durations.json.

المصدر: archive.org — نفس الروابط اللي public/js/data.js بيبنيها (اسم الملف مرقّم بثلاث خانات).
القياس بـ ffprobe على الملف نفسه، مش تقدير من عدد الآيات.
التشغيل: python3 scripts/probe_reciter_durations.py
"""
import json
import os
import subprocess
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BASES = [
    "https://archive.org/download/quran-murattal-aaqib-azeez-cc0/",
    "https://archive.org/download/quran-murattal-aaqib-azeez-by-sa/",
]
OUT = os.path.join(ROOT, "content", "reciter-durations.json")


def listing(base):
    item = base.rstrip("/").rsplit("/", 1)[-1]
    with urllib.request.urlopen("https://archive.org/metadata/" + item, timeout=60) as r:
        return set(f["name"] for f in json.load(r)["files"])


def main():
    available = {}
    for base in BASES:
        for name in listing(base):
            available.setdefault(name, base)
    data = {"_note": "مدد ملفات التلاوة الفعلية بالثواني (ffprobe على ملف archive.org نفسه). تُعاد بـ scripts/probe_reciter_durations.py"}
    for s in range(1, 115):
        name = str(s).zfill(3) + ".mp3"
        if name not in available:
            continue
        url = available[name] + name
        try:
            d = subprocess.run(
                ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", url],
                capture_output=True, text=True, timeout=180,
            ).stdout.strip()
            data[str(s)] = round(float(d), 2)
        except Exception as e:
            print("skip", s, e)
    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2, sort_keys=True)
        f.write("\n")
    print("wrote", OUT, len(data) - 1, "surahs")


if __name__ == "__main__":
    main()
