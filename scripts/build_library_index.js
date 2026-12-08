"use strict";
/* build_library_index.js — يبني صفحة المكتبة /articles/ من الداتا.
 * يقرأ: public/keep-articles.json (نفس الملف اللي الوركر والـsitemap بيقروا منه)
 *        + content/articles/*.json (العناوين والوصف والكيكر)
 * يكتب: public/articles/index.html فقط. ما بيلمسش أي صفحة مقال.
 * السبب: الصفحة كانت مكتوبة بالإيد وواقفة عند ٢١ مقالًا، فالمقالات الجديدة
 * ما كانش ليها أي رابط داخل من المكتبة. */
const fs = require("fs");
const path = require("path");
const { hdrNav } = require("./site_nav.js");

const ROOT = path.join(__dirname, "..");
const PUBLIC = path.join(ROOT, "public");
const CONTENT = path.join(ROOT, "content", "articles");
const ORIGIN = "https://quranreels.chatora.us.ci";
const VERIF = "IHmoe5QFrC77PbZdh2O0MeZFLIKwg-saA50td32AcQo";

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const trim = (s, n) => {
  const t = String(s || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  return t.length > n ? t.slice(0, n - 1).trimEnd() + "…" : t;
};

const keep = new Set(JSON.parse(fs.readFileSync(path.join(PUBLIC, "keep-articles.json"), "utf8")));

const items = fs
  .readdirSync(CONTENT)
  .filter((f) => f.endsWith(".json"))
  .map((f) => {
    try { return JSON.parse(fs.readFileSync(path.join(CONTENT, f), "utf8")); } catch { return null; }
  })
  .filter((a) => a && a.slug && (a.lang || "ar") === "ar" && keep.has(a.slug))
  .filter((a) => fs.existsSync(path.join(PUBLIC, "articles", a.slug, "index.html")))
  .sort((a, b) => String(b.published || "").localeCompare(String(a.published || "")));

const groups = new Map();
for (const a of items) {
  const k = a.kicker || "مقالات";
  if (!groups.has(k)) groups.set(k, []);
  groups.get(k).push(a);
}
const ordered = [...groups.entries()].sort((p, q) => q[1].length - p[1].length || (p[0] < q[0] ? -1 : 1));

const LOGO = '<span class="brand-logo"><svg viewBox="0 0 64 64" fill="none"><path d="M46 10a22 22 0 1 0 7 30A17.5 17.5 0 1 1 46 10z" fill="#1d1403"/><circle cx="49" cy="19" r="3.4" fill="#1d1403"/></svg></span>';

const cards = (list) =>
  '<div class="rc-grid">' +
  list
    .map(
      (a) =>
        '<a class="rc-card" href="/articles/' + a.slug + '/"><b>' + esc(a.cardTitle || a.h1) + "</b><i>" +
        esc(trim(a.cardNote || a.desc, 70)) + "</i></a>"
    )
    .join("") +
  "</div>";

const sections = ordered
  .map(
    ([kicker, list]) =>
      '<section class="lp-sec" id="' + encodeURIComponent(kicker).replace(/%/g, "k") + '"><h2>' + esc(kicker) +
      ' <span class="muted">(' + list.length + ")</span></h2>" + cards(list) + "</section>"
  )
  .join("\n");

const ld = {
  "@context": "https://schema.org",
  "@type": "CollectionPage",
  name: "مكتبة مقالات قرآن ريلز",
  url: ORIGIN + "/articles/",
  inLanguage: "ar",
  isPartOf: { "@type": "WebSite", name: "قرآن ريلز", url: ORIGIN + "/" },
  mainEntity: {
    "@type": "ItemList",
    numberOfItems: items.length,
    itemListElement: items.map((a, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: a.cardTitle || a.h1,
      url: ORIGIN + "/articles/" + a.slug + "/",
    })),
  },
};

const title = "مكتبة المقالات — " + items.length + " دليلًا عمليًا | قرآن ريلز";
const desc = "مكتبة مقالات قرآن ريلز: " + items.length + " دليلًا عمليًا في الصلاة والطهارة والأذكار والحفظ والتقويم والزكاة وصناعة المقاطع القرآنية، محدَّثة من نفس قائمة الفهرسة التي يقرأها الموقع.";

const html = `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<meta name="robots" content="index, follow">
<link rel="canonical" href="${ORIGIN}/articles/">
<link rel="alternate" hreflang="ar" href="${ORIGIN}/articles/">
<link rel="alternate" hreflang="en" href="${ORIGIN}/en/articles/">
<link rel="alternate" hreflang="x-default" href="${ORIGIN}/articles/">
<meta name="google-site-verification" content="${VERIF}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="قرآن ريلز">
<meta property="og:locale" content="ar_AR">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${ORIGIN}/articles/">
<meta property="og:image" content="${ORIGIN}/img/og-cover.jpg?v=2">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#050f0c">
<link rel="icon" href="${ORIGIN}/img/icon.svg">
<link rel="stylesheet" href="/css/style.css?v=3">
<link rel="stylesheet" href="/css/articles.css?v=1">
<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, "\\u003c")}</script>
</head>
<body>
<header class="hdr"><div class="container header-in"><a class="brand" href="/">${LOGO}<span>قرآن ريلز<small>مكتبة المقالات</small></span></a>${hdrNav("ar")}<a class="btn btn-em" href="/#/">🎬 ابدأ الآن</a></div></header>
<main class="lp-sec">
<div class="container">
<h1>مكتبة المقالات</h1>
<p class="lead">${items.length} دليلًا عمليًا، مرتّبة بالموضوع. كل مقال يربط على مقالات ذات صلة من نفس الباب، والصفحة دي بتُبنى من نفس قائمة الفهرسة اللي بيقرأها الموقع والـsitemap، فما فيش مقال مفهرس خارجها.</p>
${sections}
</div>
</main>
<footer class="footer" style="margin-top:40px"><div class="container foot-bottom"><span>© 2026 قرآن ريلز — <a href="/">الصفحة الرئيسية</a> · <a href="/ar/quran-video-maker/">صانع الفيديو</a> · <a href="/blog/">المدونة</a> · <a href="/ar/islamic-tools/">الأدوات</a></span></div></footer>
</body>
</html>
`;

fs.writeFileSync(path.join(PUBLIC, "articles", "index.html"), html, "utf8");
console.log("✓ /articles/ — " + items.length + " مقالًا في " + ordered.length + " موضوعًا");
