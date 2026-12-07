#!/usr/bin/env python3
"""publish_article.py — مسار نشر مقال واحد من md إلى اللايف مع القياس.

الاستخدام:
  python3 scripts/publish_article.py --md /downloads/x.md --hero /downloads/x-<hash>.jpg --og /downloads/x-og-<hash>.jpg [--dry-run]

يعمل: تحقق الأبعاد → نسخ الصور → md2json → إصلاح cta/related → keep_list → build_editorial →
build_sitemap → check_keep_list → apply_noindex --check → commit/push (لو PUSH_URL موجود) →
deploy (لو CF_TOKEN موجود) → قياس من اللايف (كلمات/h2/h3/لينكات/robots/lang/صور/لينكات داخلية).

لا يطبع أي توكن. المتغيرات: PUSH_URL (اختياري)، CF_TOKEN (اختياري).
"""
import argparse, json, os, re, subprocess, sys, time, urllib.request, io

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ORIGIN = "https://quranreels.chatora.us.ci"
ART = os.path.join(ROOT, "public", "img", "articles")


def sh(cmd, check=True):
    p = subprocess.run(cmd, cwd=ROOT, shell=isinstance(cmd, str), capture_output=True, text=True)
    if check and p.returncode != 0:
        print("FAILED:", cmd if isinstance(cmd, str) else " ".join(cmd))
        print(p.stdout[-2000:]); print(p.stderr[-2000:])
        sys.exit(1)
    return p


def dims(path):
    from PIL import Image
    return Image.open(path).size


def front(path):
    raw = open(path, encoding="utf-8").read()
    fm = raw.split("\n---\n", 1)[0]
    meta = {}
    for line in fm.splitlines()[1:]:
        if ":" in line:
            k, v = line.split(":", 1)
            meta[k.strip()] = v.strip()
    return meta


def fetch(url, tries=6, want_miss=False):
    last = (0, b"")
    for i in range(tries):
        sep = "&" if "?" in url else "?"
        req = urllib.request.Request(url + sep + "cb=%d%d" % (os.getpid(), i * 7919 + 31),
                                     headers={"User-Agent": "Mozilla/5.0", "Cache-Control": "no-cache"})
        try:
            with urllib.request.urlopen(req, timeout=25) as r:
                d = r.read()
                if not want_miss or r.headers.get("cf-cache-status") == "MISS":
                    return r.status, d
                last = (r.status, d)
        except Exception as e:
            last = (getattr(e, "code", 0), b"")
    return last


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--md", required=True)
    ap.add_argument("--hero", required=True)
    ap.add_argument("--og", required=True)
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args()

    meta = front(a.md)
    slug, lang = meta["slug"], meta.get("lang", "ar")
    hw, hh = dims(a.hero)
    ow, oh = dims(a.og)
    ok = (hw, hh) == (1600, 900) and (ow, oh) == (1200, 630)
    print("dims: hero %sx%s · og %sx%s %s" % (hw, hh, ow, oh, "OK" if ok else "WRONG"))
    if not ok:
        sys.exit("أبعاد غير مطابقة — وقفت")

    os.makedirs(ART, exist_ok=True)
    subprocess.run(["cp", a.hero, os.path.join(ART, slug + ".jpg")], check=True)
    subprocess.run(["cp", a.og, os.path.join(ART, slug + "-og.jpg")], check=True)
    print(sh(["python3", "scripts/md2json.py", a.md]).stdout.strip())

    jp = os.path.join(ROOT, "content", "articles", slug + ".json")
    d = json.load(open(jp, encoding="utf-8"))
    if d["cta"]["href"] == "/quran-video-maker/":
        d["cta"]["href"] = "/%s/quran-video-maker/" % ("ar" if lang == "ar" else "en")
    rel = []
    for x in d.get("related", []):
        x = str(x).strip()
        if "[object" in x:
            continue
        x = re.sub(r"^/?(?:en/)?articles/", "", x).strip("/")
        if x and x != slug:
            rel.append(x)
    d["related"] = rel or d.get("related", [])
    json.dump(d, open(jp, "w", encoding="utf-8"), ensure_ascii=False, indent=2)

    sh(["node", "scripts/build_keep_list.js"])
    sh(["node", "scripts/build_editorial.js"])
    # hreflang مالكه خريطة واحدة: البيلد بيعيد كتابة صفحات المقالات، فالسكربت بيعيد الوسوم بعدها
    sh(["node", "scripts/fix_hreflang.js"])
    sh(["python3", "scripts/optimize_heroes.py"])  # نسخة ٨٠٠px + ضغط أي hero فوق ٣٠٠KB
    sh(["node", "scripts/build_sitemap.js"])
    sh(["node", "scripts/check_keep_list.js"])
    sh(["node", "scripts/apply_noindex.js", "--check"])
    page = os.path.join(ROOT, "public", ("en/" if lang == "en" else "") + "articles", slug, "index.html")
    html = open(page, encoding="utf-8").read()
    print("built: %s · %d bytes · robots=%s" % (page, len(html),
          re.search(r'name="robots" content="([^"]+)"', html).group(1)))

    if a.dry_run:
        print(sh("git status --porcelain | head -20").stdout)
        return

    # بوابة قبل النشر: حاسبة الزكاة على اللايف (منفصلة عن pretest لأنها محتاجة متصفح وشبكة)
    vp = subprocess.run(["node", "tests/zakat_nisab_test.js"], cwd=ROOT, capture_output=True, text=True)
    if vp.returncode == 0:
        line = [l for l in vp.stdout.strip().splitlines() if l.startswith("ZAKAT:")]
        print("verify:zakat OK", line[-1] if line else "")
    elif vp.returncode == 2:
        print("verify:zakat SKIPPED (مفيش متصفح على الجهاز ده)")
    else:
        print("verify:zakat FAILED — وقفت قبل النشر")
        print("\n".join(l for l in vp.stdout.splitlines() if l.startswith("FAIL"))[:1200])
        sys.exit(1)

    sh("git add -A && git commit -q -m 'نشر %s (%s)' || true" % (slug, lang))
    head = sh("git rev-parse --short HEAD").stdout.strip()
    push_url = os.environ.get("PUSH_URL")
    if push_url:
        # لا نطبع رابط الدفع أبدًا: أي خطأ من git قد يظهر التوكن. نلتقط stderr ونحجبه.
        p = subprocess.run(["git", "push", "-q", push_url, "HEAD:main"], cwd=ROOT,
                           capture_output=True, text=True,
                           env=dict(os.environ, GIT_TERMINAL_PROMPT="0"))
        if p.returncode != 0:
            msg = re.sub(r"https://[^@\s]*@", "https://REDACTED@", p.stderr)[-600:]
            print("PUSH FAILED:", msg)
            sys.exit(1)
        print("pushed", head)
    else:
        print("no PUSH_URL — commit only", head)
    cf = os.environ.get("CF_TOKEN")
    if cf:
        env = dict(os.environ, CLOUDFLARE_API_TOKEN=cf)
        p = subprocess.run("npm run deploy:cf", cwd=ROOT, shell=True, capture_output=True, text=True, env=env)
        ver = re.search(r"Current Version ID: (\S+)", p.stdout + p.stderr)
        print("deploy", "ok" if p.returncode == 0 else "FAILED", ver.group(1) if ver else "")
        time.sleep(14)

    path = ("/en" if lang == "en" else "") + "/articles/%s/" % slug
    st, body = fetch(ORIGIN + path, want_miss=True)
    s = body.decode("utf-8", "ignore")
    m = re.search(r'<article class="ed-body">(.*?)</article>', s, re.S)
    art = m.group(1) if m else ""
    words = len(re.sub(r"<[^>]+>", " ", art).split())
    print("\nPAGE %s %s · words %d · h2 %d · h3 %d · in-body links %d · robots %s · %s" % (
        path, st, words, art.count("<h2"), art.count("<h3"), len(re.findall(r"<a ", art)),
        (re.search(r'name="robots" content="([^"]+)"', s) or [None, "none"])[1] if re.search(r'name="robots"', s) else "none",
        (re.search(r"<html[^>]*>", s) or ["?"])[0]))
    # الـhrefs بالحرف — الاقتباس المفرد والزوجي الاتنين، عشان مايتقريش غلط
    body_links = re.findall(r"<a\s[^>]*href=[\"']([^\"']+)[\"']", art)
    print("IN-BODY HREFS " + str(len(body_links)) + ": " + " ".join(body_links))
    for img in ["/img/articles/%s.jpg" % slug, "/img/articles/%s-og.jpg" % slug]:
        statuses = []
        for _ in range(5):
            st2, d2 = fetch(ORIGIN + img)
            statuses.append(st2)
        good = [x for x in statuses if x == 200]
        print("IMG %s statuses=%s dims=%s" % (img, statuses,
              dims(io.BytesIO(d2)) if good else "n/a"))
    links = sorted({l.rstrip("/") + "/" for l in re.findall(r'href="(/[^"#]*)"', s)
                    if not l.startswith(("/img/", "/css/", "/js/", "/fonts/"))})
    bad = []
    for l in links:
        st3, _ = fetch(ORIGIN + l, tries=2)
        if st3 != 200:
            bad.append((l, st3))
    print("LINKS %d checked · not200=%s" % (len(links), bad))


if __name__ == "__main__":
    main()
