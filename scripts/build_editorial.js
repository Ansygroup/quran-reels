"use strict";
/* build_editorial.js — يبني صفحات الـ٤٠ مقالًا التحريرية من content/articles/*.json
   عربي → public/articles/<slug>/index.html · إنجليزي → public/en/articles/<slug>/index.html
   لا يلمس أي صفحة قديمة. التشغيل: node scripts/build_editorial.js [slug] */
const fs = require("fs");
const path = require("path");
const { hdrNav } = require("./site_nav.js");

const ROOT = path.join(__dirname, "..");
const PUBLIC = path.join(ROOT, "public");
const CONTENT = path.join(ROOT, "content", "articles");
const ORIGIN = "https://quranreels.chatora.us.ci";
const VERIF = "IHmoe5QFrC77PbZdh2O0MeZFLIKwg-saA50td32AcQo";
/* عناقيد الموضوع: بتحدد الأداة المناسبة لكل مقال، وبها نكمل «مقالات ذات صلة» من نفس العنقود */
const CLUSTERS = [
  { key: "salah", hub: { href: "/ar/salah/", name: "الصلاة والطهارة والأذكار" }, ar: "الصلاة والأذكار", tool: { ar: "/ar/prayer-times/", en: "/en/prayer-times/" }, toolName: { ar: "مواقيت الصلاة", en: "Prayer times" },
    slugs: ["wudu-step-by-step-ar", "adhkar-after-salah-ar", "tahajjud-how-to-ar", "istikhara-guide-ar", "morning-evening-adhkar-ar", "surah-kahf-friday-ar"] },
  { key: "hifz", hub: { href: "/ar/hifz/", name: "الحفظ والتلاوة" }, ar: "الحفظ والتلاوة", tool: { ar: "/ar/quran-khatma/", en: "/en/quran-khatma/" }, toolName: { ar: "خطة الختمة", en: "Khatma planner" },
    slugs: ["memorize-quran-in-a-year", "easiest-way-to-memorize-quran", "quran-for-kids-memorization", "khatma-plan-30-days-ar", "best-quran-reciters-guide", "calm-quran-for-sleep", "tajweed-for-beginners-ar"] },
  { key: "video-ar", ar: "فيديو القرآن", tool: { ar: "/ar/quran-video-maker/", en: "/en/quran-video-maker/" }, toolName: { ar: "صانع فيديو القرآن", en: "Quran video maker" },
    slugs: ["quran-black-screen-video", "quran-whatsapp-status", "short-quran-clips-guide", "quran-audio-download-rights"] },
  { key: "video-en", hub: { href: "/en/quran-video/", name: "Making Quran videos" }, ar: "Quran video", tool: { ar: "/ar/quran-video-maker/", en: "/en/quran-video-maker/" }, toolName: { ar: "صانع فيديو القرآن", en: "Quran video maker" },
    slugs: ["quran-video-export-specs", "quran-reels-generator-guide", "quran-translation-video-guide", "quran-copyright-explained", "quran-video-editing-capcut", "quran-video-how-to-first-video", "quran-video-maker-free-guide"] },
  { key: "zakat", ar: "الزكاة", tool: { ar: "/ar/zakat-calculator/", en: "/ar/zakat-calculator/" }, toolName: { ar: "حاسبة الزكاة", en: "Zakat calculator" },
    slugs: ["zakat-egp-calculator"] },
];
const clusterOf = slug => CLUSTERS.find(c => c.slugs.includes(slug)) || null;

/* أزواج العربي/الإنجليزي: النسخة الإنجليزية من مقال عربي (أو العكس).
   كانت معلومة في بيانات الصفحة نفسها، فلما انبنى المقال من جديد ضاع بلوك الـhreflang.
   هنا في المولّد: إعادة الرندر ما بتمسحوش، وأي مقال جديد له توأم يتضاف في سطر واحد. */
const TWINS = {
  "islamic-inheritance-steps-ar": "islamic-inheritance-calculator-guide",
  "khatma-plan-30-days-ar": "quran-khatma-30-days",
  "prayer-times-by-location-ar": "prayer-times-calculation-guide",
  "qibla-from-my-location-ar": "qibla-compass-accuracy",
  "zakat-egp-calculator": "zakat-gold-savings-guide",
};
/* الاتجاه التاني: صفحة إنجليزية بتلاقي توأمها العربي من نفس الجدول */
const TWINS_REV = Object.fromEntries(Object.entries(TWINS).map(([ar, en]) => [en, ar]));
const twinOf = (a) => a.twin || TWINS[a.slug] || TWINS_REV[a.slug] || null;

/* بعض المقالات القديمة بتكتب «ذات صلة» ككائنات {href,title} مش سلاج. نوحّدها هنا. */
const relSlugOf = (r) => {
  if (!r) return "";
  if (typeof r === "string") return r.replace(/^\/articles\//, "").replace(/^\/en\/articles\//, "").replace(/\/$/, "");
  return relSlugOf(r.slug || r.href || "");
};


/* hreflang للصفحة نفسها + توأمها + x-default على العربية. */
function hreflangTags(a, loc) {
  const tw = twinOf(a);
  if (!tw) return "";
  const lang = a.lang === "en" ? "en" : "ar";
  const arUrl = lang === "ar" ? loc : ORIGIN + "/articles/" + tw + "/";
  const enUrl = lang === "en" ? loc : ORIGIN + "/en/articles/" + tw + "/";
  return '<link rel="alternate" hreflang="ar" href="' + arUrl + '">\n' +
    '<link rel="alternate" hreflang="en" href="' + enUrl + '">\n' +
    '<link rel="alternate" hreflang="x-default" href="' + arUrl + '">\n';
}

/* شبكة «مقالات ذات صلة» من الداتا: نبدأ باختيار الكاتب، ثم نكمل بعدل —
   المقال اللي عنده أقل روابط داخلة بياخد الأولوية، وبنفضّل نفس الموضوع/العنقود.
   النتيجة: كل مقال بيربط ٣-٤، وكل مقال بيوصله ٣ على الأقل. */
function buildRelatedGraph(all) {
  const graph = new Map();
  for (const lang of ["ar", "en"]) {
    const items = all.filter((x) => (x.lang === "en" ? "en" : "ar") === lang);
    const byslug = new Map(items.map((x) => [x.slug, x]));
    const inbound = new Map(items.map((x) => [x.slug, 0]));
    const score = (a, x) => {
      let v = inbound.get(x.slug) || 0;
      if (a.kicker && x.kicker && a.kicker === x.kicker) v -= 1000;
      const ca = clusterOf(a.slug), cx = clusterOf(x.slug);
      if (ca && cx && ca.key === cx.key) v -= 500;
      return v;
    };
    for (const a of items) {
      const picks = (a.related || []).map((r) => relSlugOf(r)).filter((sl) => byslug.has(sl) && sl !== a.slug);
      graph.set(a.slug, [...new Set(picks)].slice(0, 4));
    }
    const recount = () => {
      for (const k of inbound.keys()) inbound.set(k, 0);
      for (const a of items) for (const sl of graph.get(a.slug)) inbound.set(sl, (inbound.get(sl) || 0) + 1);
    };
    recount();
    /* ١) كل مقال يربط ٣ على الأقل، بأقل المقالات واردًا أولًا */
    for (const a of items) {
      let guard = 0;
      while (graph.get(a.slug).length < 3 && guard++ < 40) {
        const pool = items.filter((x) => x.slug !== a.slug && !graph.get(a.slug).includes(x.slug));
        if (!pool.length) break;
        pool.sort((p, q) => score(a, p) - score(a, q) || (p.slug < q.slug ? -1 : 1));
        const pick = pool[0];
        graph.get(a.slug).push(pick.slug);
        inbound.set(pick.slug, (inbound.get(pick.slug) || 0) + 1);
      }
    }
    /* ٢) إصلاح الوارد: أي مقال بيوصله أقل من ٣ نُدخله في قائمة غيره،
       وإذا كانت القائمة كاملة نستبدل وصلة عندها وارد زائد. */
    let guard = 0;
    while (guard++ < items.length * 10) {
      const needy = items.filter((x) => (inbound.get(x.slug) || 0) < 3);
      if (!needy.length) break;
      const target = needy.sort((p, q) => (inbound.get(p.slug) || 0) - (inbound.get(q.slug) || 0) || (p.slug < q.slug ? -1 : 1))[0];
      const hosts = items.filter((h) => h.slug !== target.slug && !graph.get(h.slug).includes(target.slug));
      if (!hosts.length) break;
      hosts.sort((p, q) => score(target, p) - score(target, q) || (p.slug < q.slug ? -1 : 1));
      let placed = false;
      for (const h of hosts) {
        const list = graph.get(h.slug);
        if (list.length < 4) {
          list.push(target.slug);
          inbound.set(target.slug, (inbound.get(target.slug) || 0) + 1);
          placed = true;
          break;
        }
        let worst = -1, worstN = 3;
        list.forEach((sl, i) => { const n = inbound.get(sl) || 0; if (n > worstN) { worstN = n; worst = i; } });
        if (worst >= 0) {
          inbound.set(list[worst], (inbound.get(list[worst]) || 0) - 1);
          list[worst] = target.slug;
          inbound.set(target.slug, (inbound.get(target.slug) || 0) + 1);
          placed = true;
          break;
        }
      }
      if (!placed) break;
    }
  }
  return graph;
}


const ICON = "data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%20viewBox='0%200%2064%2064'%3E%3Crect%20width='64'%20height='64'%20rx='16'%20fill='%23050f0c'/%3E%3Cpath%20d='M44%2014a20%2020%200%201%200%206%2026A16%2016%200%201%201%2044%2014z'%20fill='%23e6c46a'/%3E%3Ccircle%20cx='46'%20cy='22'%20r='3'%20fill='%23e6c46a'/%3E%3C/svg%3E";

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const strip = (s) => String(s).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const words = (s) => (strip(s).match(/[A-Za-z0-9\u0621-\u064A\u0600-\u06FF]+/g) || []).length;

function loadAll() {
  if (!fs.existsSync(CONTENT)) return [];
  return fs.readdirSync(CONTENT).filter((f) => f.endsWith(".json")).map((f) => {
    const p = path.join(CONTENT, f);
    const a = JSON.parse(fs.readFileSync(p, "utf8"));
    a.__file = p;
    return a;
  });
}

const L = {
  ar: {
    dir: "rtl", htmlLang: "ar", site: "قرآن ريلز", lib: "مكتبة المقالات",
    home: "الرئيسية", library: "المكتبة", toc: "في هذا المقال", faq: "الأسئلة الشائعة",
    refs: "المراجع", related: "مقالات ذات صلة", read: "دقائق قراءة", by: "بقلم",
    updated: "آخر تحديث", ctaBtn: "ابدأ الآن", more: "كل المقالات",
  },
  en: {
    dir: "ltr", htmlLang: "en", site: "Quran Reels", lib: "Articles",
    home: "Home", library: "Articles", toc: "In this article", faq: "FAQ",
    refs: "References", related: "Related articles", read: "min read", by: "By",
    updated: "Updated", ctaBtn: "Start now", more: "All articles",
  },
};

const LOGO_AR = '<span class="brand-logo"><svg viewBox="0 0 64 64" fill="none"><path d="M46 10a22 22 0 1 0 7 30A17.5 17.5 0 1 1 46 10z" fill="#1d1403"/><circle cx="49" cy="19" r="3.4" fill="#1d1403"/></svg></span>';

function header(lang) {
  const t = L[lang];
  if (lang === "en") {
    return '<header class="hdr"><div class="container header-in"><a class="brand" href="/en/"><img src="/img/icon-192.png" width="110" height="110" alt="Quran Reels" decoding="async"></a>' +
      '<nav class="hdr-nav" aria-label="Site"><a href="/en/quran-video-maker/">Video maker</a><a href="/en/tools/">Tools</a><a href="/en/articles/">Articles</a></nav>' +
      '<a class="btn btn-em" href="/en/quran-video-maker/">Make a video</a></div></header>';
  }
  return '<header class="hdr"><div class="container header-in"><a class="brand" href="/">' + LOGO_AR + '<span>' + t.site + '<small>' + t.lib + '</small></span></a>' +
    hdrNav("ar") + '<a class="btn btn-em" href="/#/">🎬 ابدأ الآن</a></div></header>';
}

function footer(lang) {
  const t = L[lang];
  const links = lang === "en"
    ? '<a href="/en/">Home</a> · <a href="/en/quran-video-maker/">Video maker</a> · <a href="/en/articles/">Articles</a> · <a href="/en/tools/">Tools</a>'
    : '<a href="/">الصفحة الرئيسية</a> · <a href="/ar/quran-video-maker/">صانع الفيديو</a> · <a href="/articles/">المكتبة</a> · <a href="/ar/islamic-tools/">الأدوات</a>';
  return '<footer class="footer" style="margin-top:40px"><div class="container foot-bottom"><span>© 2026 ' + t.site + ' — ' + links + '</span></div></footer>';
}

function renderBlocks(blocks) {
  const out = [], toc = [];
  for (const b of blocks) {
    if (b.t === "h2") {
      const id = "s" + (toc.length + 1);
      toc.push([id, b.x]);
      out.push('<h2 id="' + id + '">' + b.x + "</h2>");
    } else if (b.t === "h3") out.push("<h3>" + b.x + "</h3>");
    else if (b.t === "p") out.push("<p>" + b.x + "</p>");
    else if (b.t === "lead") out.push('<p class="ed-lead">' + b.x + "</p>");
    else if (b.t === "ul") out.push("<ul>" + b.items.map((x) => "<li>" + x + "</li>").join("") + "</ul>");
    else if (b.t === "ol") out.push("<ol>" + b.items.map((x) => "<li>" + x + "</li>").join("") + "</ol>");
    else if (b.t === "steps") out.push('<ol class="ed-steps">' + b.items.map((x) => "<li>" + x + "</li>").join("") + "</ol>");
    else if (b.t === "callout") out.push('<div class="ed-callout' + (b.kind === "tip" ? " tip" : "") + '">' + (b.title ? "<h3>" + b.title + "</h3>" : "") + "<p>" + b.x + "</p></div>");
    else if (b.t === "quote") out.push('<blockquote class="ed-quote"><p>' + b.text + "</p>" + (b.cite ? "<cite>" + b.cite + "</cite>" : "") + "</blockquote>");
    else if (b.t === "table") {
      out.push('<div class="ed-table"><table>' + (b.caption ? "<caption>" + b.caption + "</caption>" : "") +
        "<thead><tr>" + b.head.map((h) => "<th>" + h + "</th>").join("") + "</tr></thead><tbody>" +
        b.rows.map((r) => "<tr>" + r.map((c) => "<td>" + c + "</td>").join("") + "</tr>").join("") +
        "</tbody></table></div>");
    } else if (b.t === "figure") out.push('<figure class="ed-figure"><img src="' + b.src + '" alt="' + esc(b.alt || "") + '" loading="lazy" decoding="async">' + (b.caption ? "<figcaption>" + b.caption + "</figcaption>" : "") + "</figure>");
    else if (b.t === "hr") out.push("<hr>");
    else throw new Error("unknown block type: " + b.t);
  }
  return { html: out.join("\n"), toc };
}

function ldJson(a, loc, img, readMin, wc) {
  const art = {
    "@context": "https://schema.org", "@type": "Article",
    headline: a.h1, description: a.desc, image: [ORIGIN + img],
    datePublished: a.published, dateModified: a.updated || a.published,
    inLanguage: a.lang, wordCount: wc, timeRequired: "PT" + readMin + "M",
    keywords: a.kw || "",
    author: { "@type": "Organization", name: a.lang === "en" ? "Quran Reels" : "قرآن ريلز", url: ORIGIN + (a.lang === "en" ? "/en/" : "/") },
    publisher: { "@type": "Organization", name: a.lang === "en" ? "Quran Reels" : "قرآن ريلز", logo: { "@type": "ImageObject", url: ORIGIN + "/img/icon-192.png" } },
    isPartOf: { "@type": "CollectionPage", "@id": ORIGIN + (a.lang === "en" ? "/en/articles/" : "/articles/") },
    mainEntityOfPage: { "@type": "WebPage", "@id": loc },
  };
  const crumbs = [
    { "@type": "ListItem", position: 1, name: a.lang === "en" ? "Home" : "الرئيسية", item: ORIGIN + (a.lang === "en" ? "/en/" : "/") },
    { "@type": "ListItem", position: 2, name: a.lang === "en" ? "Articles" : "المكتبة", item: ORIGIN + (a.lang === "en" ? "/en/articles/" : "/articles/") },
    { "@type": "ListItem", position: 3, name: a.h1, item: loc },
  ];
  const parts = [
    JSON.stringify(art),
    JSON.stringify({ "@context": "https://schema.org", "@type": "BreadcrumbList", itemListElement: crumbs }),
  ];
  if (a.faq && a.faq.length) {
    parts.push(JSON.stringify({
      "@context": "https://schema.org", "@type": "FAQPage",
      mainEntity: a.faq.map(([q, x]) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: strip(x) } })),
    }));
  }
  return parts.map((p) => '<script type="application/ld+json">' + p.replace(/</g, "\\u003c") + "</script>").join("\n");
}

function page(a, all, relArg) {
  const lang = a.lang === "en" ? "en" : "ar";
  const t = L[lang];
  const base = lang === "en" ? "/en/articles/" : "/articles/";
  const loc = ORIGIN + base + a.slug + "/";
  const { html, toc } = renderBlocks(a.blocks);
  const bodyText = [a.dek, html].join(" ") + " " + (a.faq || []).map((x) => x.join(" ")).join(" ");
  const wc = words(bodyText);
  const readMin = Math.max(3, Math.round(wc / (lang === "en" ? 220 : 190)));
  const img = a.hero.src;
  const ogImg = a.hero.og || img;
  /* أبعاد الهيرو الحقيقية: مش كل صورة مربعة، والقص على ١:١ كان بيقطع الصور العريضة */
  const dims = imgDims(path.join(PUBLIC, img));
  const heroW = dims ? dims[0] : 1200, heroH = dims ? dims[1] : 1200;
  const tocHtml = toc.length >= 3
    ? '<nav class="ed-toc" aria-label="' + t.toc + '"><h2>' + t.toc + "</h2><ol>" + toc.map(([id, x]) => '<li><a href="#' + id + '">' + x + "</a></li>").join("") + "</ol></nav>"
    : "";
  const faqHtml = (a.faq && a.faq.length)
    ? '<section class="ed-faq-sec"><h2 id="faq">' + t.faq + '</h2><div class="ed-faq">' + a.faq.map(([q, x]) => "<details><summary>" + q + "</summary><p>" + x + "</p></details>").join("") + "</div></section>"
    : "";
  const refsHtml = (a.refs && a.refs.length)
    ? '<section class="ed-refs"><h2>' + t.refs + "</h2><ol>" + a.refs.map((r) => "<li>" + r + "</li>").join("") + "</ol></section>"
    : "";
  const ctaHtml = a.cta
    ? '<div class="ed-cta"><p>' + a.cta.text + '</p><a class="btn btn-em" href="' + a.cta.href + '">' + a.cta.label + "</a></div>"
    : "";
  const cluster = clusterOf(a.slug);
  /* ذات صلة: الشبكة المحسوبة من الداتا (٣-٤ لكل مقال، موزّعة بعدل) */
  const relSlugs = (relArg && relArg.get && relArg.get(a.slug)) || [];
  const relList = [];
  const pushRel = (x) => { if (x && x.slug !== a.slug && !relList.some(r => r.slug === x.slug)) relList.push(x); };
  relSlugs.map((s) => all.find((x) => x.slug === s && x.lang === lang)).forEach(pushRel);
  if (relList.length < 3) {
    (a.related || []).map((r) => all.find((x) => x.slug === relSlugOf(r) && x.lang === lang)).forEach(pushRel);
    if (cluster) cluster.slugs.map((s) => all.find((x) => x.slug === s && x.lang === lang)).forEach(pushRel);
    all.filter((x) => x.lang === lang && x.slug !== a.slug).forEach(pushRel);
  }
  const rel = relList.slice(0, 4);
  const hubHtml = cluster && cluster.hub
    ? '<p class="ed-hub-link" style="margin:14px 0 0;font-size:.92rem;color:var(--muted)">' + (lang === "en" ? "This article is part of the path: " : "هذا المقال جزء من مسار: ") + '<a href="' + cluster.hub.href + '" style="color:var(--gold-3);font-weight:700">' + esc(cluster.hub.name) + "</a></p>"
    : "";
  const clusterTop = cluster && cluster.hub
    ? '<a class="ed-cluster" href="' + cluster.hub.href + '"><span>' + (lang === "en" ? "Part of the path" : "ضمن المسار") + '</span><b>' + esc(cluster.hub.name) + '</b><i>' + (lang === "en" ? "See the whole cluster" : "شوف العنقود كامل") + "</i></a>"
    : "";
  const toolHref = cluster ? (cluster.tool[lang] || cluster.tool.ar) : "";
  const toolName = cluster ? (cluster.toolName[lang] || cluster.toolName.ar) : "";
  const toolHtml = toolHref
    ? '<section class="ed-related"><h2>' + (lang === "en" ? "Tool for this topic" : "أداة هذا الموضوع") + '</h2><div class="ed-related-grid"><a href="' + toolHref + '">' + esc(toolName) + "<span>" + (lang === "en" ? "Free, in your browser, no account" : "مجانية، في متصفحك، بلا حساب") + "</span></a></div></section>"
    : "";
  const relHtml = rel.length
    ? '<section class="ed-related"><h2>' + t.related + "</h2><div class=\"ed-related-grid\">" + rel.map((r) => '<a href="' + base + r.slug + '/">' + r.cardTitle + "<span>" + (r.cardNote || "") + "</span></a>").join("") + "</div></section>"
    : "";
  const metaLine = [
    "<span>" + t.by + " <b>" + (lang === "en" ? "Quran Reels editorial" : "تحرير قرآن ريلز") + "</b></span>",
    '<span><time datetime="' + a.published + '">' + (a.publishedHuman || a.published) + "</time></span>",
    "<span>" + readMin + " " + t.read + "</span>",
    a.updated && a.updated !== a.published ? "<span>" + t.updated + " <time datetime=\"" + a.updated + "\">" + (a.updatedHuman || a.updated) + "</time></span>" : "",
  ].filter(Boolean).join("");

  return '<!DOCTYPE html>\n<html lang="' + t.htmlLang + '" dir="' + t.dir + '">\n<head>\n<meta charset="UTF-8">\n' +
    '<meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">\n' +
    "<title>" + esc(a.title) + "</title>\n" +
    '<meta name="description" content="' + esc(a.desc) + '">\n' +
    '<meta name="keywords" content="' + esc(a.kw || "") + '">\n' +
    '<meta name="robots" content="index, follow, max-image-preview:large">\n' +
    '<link rel="canonical" href="' + loc + '">\n' +
    hreflangTags(a, loc) +
    '<meta name="google-site-verification" content="' + VERIF + '">\n' +
    '<meta property="og:type" content="article">\n' +
    '<meta property="og:site_name" content="' + t.site + '">\n' +
    '<meta property="og:locale" content="' + (lang === "en" ? "en_US" : "ar_AR") + '">\n' +
    '<meta property="og:title" content="' + esc(a.title) + '">\n' +
    '<meta property="og:description" content="' + esc(a.desc) + '">\n' +
    '<meta property="og:url" content="' + loc + '">\n' +
    '<meta property="og:image" content="' + ORIGIN + ogImg + '">\n' +
    '<meta property="article:published_time" content="' + a.published + '">\n' +
    '<meta property="article:modified_time" content="' + (a.updated || a.published) + '">\n' +
    '<meta name="twitter:card" content="summary_large_image">\n' +
    '<meta name="twitter:title" content="' + esc(a.title) + '">\n' +
    '<meta name="twitter:description" content="' + esc(a.desc) + '">\n' +
    '<meta name="twitter:image" content="' + ORIGIN + ogImg + '">\n' +
    '<meta name="theme-color" content="#050f0c">\n' +
    '<link rel="icon" href="' + ICON + '">\n' +
    '<link rel="apple-touch-icon" href="/img/icon-192.png?v=2">\n' +
    '<link rel="stylesheet" href="/css/style.css?v=3">\n' +
    '<link rel="stylesheet" href="/css/editorial.css?v=4">\n' +
    ldJson(a, loc, ogImg, readMin, wc) + "\n</head>\n<body>\n" + header(lang) +
    '<main class="ed-main"><div class="ed-wrap">' +
    '<nav class="ed-crumb"><a href="' + (lang === "en" ? "/en/" : "/") + '">' + t.home + '</a> ← <a href="' + base + '">' + t.library + "</a> ← " + a.h1 + "</nav>" +
    '<header class="ed-head">' +
    (a.kicker ? '<span class="ed-kicker">' + a.kicker + "</span>" : "") +
    '<h1 class="ed-h1">' + a.h1 + "</h1>" +
    '<p class="ed-dek">' + a.dek + "</p>" +
    '<div class="ed-meta">' + metaLine + "</div></header>" + clusterTop +
    '<div class="ed-hero"><figure><img src="' + img + '" alt="' + esc(a.hero.alt) + '" width="' + heroW + '" height="' + heroH + '" style="aspect-ratio:' + heroW + '/' + heroH + '" fetchpriority="high" decoding="async" srcset="' + img.replace(/\.jpg$/, '-800.jpg') + ' 800w, ' + img + ' ' + heroW + 'w" sizes="(max-width: 760px) 100vw, ' + heroW + 'px">' +
    (a.hero.caption ? "<figcaption>" + a.hero.caption + "</figcaption>" : "") + "</figure></div>" +
    tocHtml +
    '<article class="ed-body">' + html + "</article>" +
    faqHtml + ctaHtml + refsHtml + hubHtml + relHtml + toolHtml +
    "</div></main>" + footer(lang) + "\n</body>\n</html>\n";
}

/* أبعاد صورة JPEG/PNG بالبايتات، عشان نكتب width/height وaspect-ratio الصح */
function imgDims(file) {
  try {
    const d = fs.readFileSync(file);
    if (d[0] === 0x89 && d[1] === 0x50) return [d.readUInt32BE(16), d.readUInt32BE(20)];
    let i = 2;
    while (i < d.length) {
      if (d[i] !== 0xFF) { i++; continue; }
      const m = d[i + 1];
      if (m >= 0xC0 && m <= 0xC3) return [d.readUInt16BE(i + 7), d.readUInt16BE(i + 5)];
      i += 2 + d.readUInt16BE(i + 2);
    }
  } catch { return null; }
  return null;
}

function main() {
  const all = loadAll();
  const graph = buildRelatedGraph(all);
  const only = process.argv[2];
  let n = 0;
  for (const a of all) {
    if (only && a.slug !== only) continue;
    const lang = a.lang === "en" ? "en" : "ar";
    const dir = path.join(PUBLIC, lang === "en" ? "en/articles" : "articles", a.slug);
    fs.mkdirSync(dir, { recursive: true });
    const html = page(a, all, graph);
    fs.writeFileSync(path.join(dir, "index.html"), html, "utf8");
    const wc = words([a.dek, renderBlocks(a.blocks).html].join(" "));
    console.log("✓ " + (lang === "en" ? "/en/articles/" : "/articles/") + a.slug + "/  (" + wc + " كلمة)");
    n++;
  }
  console.log("built " + n + " article page(s)");
}

if (require.main === module) {
  main();
  /* كل مسار بيولّد صفحات مقالات لازم يعدّي على أمثلنة الصور (نسخة ٨٠٠px + ضغط فوق ٣٠٠KB).
   * الفشل هنا بيوقف النشر (exit 1) بدل ما ينشر صور تقيلة بصمت. */
  try {
    require("child_process").execFileSync("python3", [require("path").join(__dirname, "optimize_heroes.py")], { stdio: "inherit" });
  } catch (e) {
    console.error("optimize_heroes failed: " + e.message);
    process.exitCode = 1;
  }
}
module.exports = { page, loadAll, buildRelatedGraph, TWINS };
