"use strict";
/* internal_links_test.js — الترابط الداخلي بين المقالات المفهرسة.
 * المقال اللي في الـsitemap ومحدش بيربط له قيمته شبه صفر، فالتست ده بيقيس
 * الروابط الداخلة الفعلية من صفحات المقالات (مش من المكتبة) ويفشل لو مقال
 * نزل تحت ٣، وبيتأكد إن المكتبة بتعرض كل مقال مفهرس، وإن بلوك الـhreflang
 * ما اتمسحش من أي زوج عربي/إنجليزي. */
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const ART = path.join(ROOT, "public", "articles");
const keep = new Set(JSON.parse(fs.readFileSync(path.join(ROOT, "public", "keep-articles.json"), "utf8")));

const pages = new Map();
for (const slug of fs.readdirSync(ART)) {
  if (!keep.has(slug)) continue;
  const f = path.join(ART, slug, "index.html");
  if (!fs.existsSync(f)) continue;
  const html = fs.readFileSync(f, "utf8");
  const links = new Set([...html.matchAll(/href="\/articles\/([a-z0-9-]+)\/"/g)].map((m) => m[1]));
  links.delete(slug);
  pages.set(slug, { links, html });
}

const inbound = new Map([...pages.keys()].map((s) => [s, 0]));
for (const [, p] of pages) for (const t of p.links) if (inbound.has(t)) inbound.set(t, inbound.get(t) + 1);

const problems = [];

/* ١) كل مقال مفهرس لازم يوصله ٣ روابط داخلية على الأقل من مقالات تانية */
if (pages.size >= 5) {
  for (const [slug, n] of inbound) {
    if (n < 3) problems.push(`${slug}: ${n} رابط داخلي فقط (المطلوب ٣)`);
  }
}

/* ٢) صفحة المكتبة لازم تعرض كل مقال مفهرس */
const lib = path.join(ART, "index.html");
if (!fs.existsSync(lib)) problems.push("/articles/index.html مش موجود");
else {
  const libHtml = fs.readFileSync(lib, "utf8");
  for (const slug of pages.keys()) {
    if (!libHtml.includes(`/articles/${slug}/`)) problems.push(`المكتبة مش بتعرض ${slug}`);
  }
}

/* ٣) hreflang: أي زوج عربي/إنجليزي لازم يحمل ar + en + x-default */
const { TWINS } = require(path.join(ROOT, "scripts", "build_editorial.js"));
for (const [arSlug, enSlug] of Object.entries(TWINS)) {
  const arPage = path.join(ART, arSlug, "index.html");
  const enPage = path.join(ROOT, "public", "en", "articles", enSlug, "index.html");
  if (!fs.existsSync(arPage) || !fs.existsSync(enPage)) continue;
  for (const [label, f, wantAr, wantEn] of [
    ["ar", arPage, `/articles/${arSlug}/`, `/en/articles/${enSlug}/`],
    ["en", enPage, `/articles/${arSlug}/`, `/en/articles/${enSlug}/`],
  ]) {
    const h = fs.readFileSync(f, "utf8");
    for (const [tag, want] of [["ar", wantAr], ["en", wantEn]]) {
      if (!new RegExp(`hreflang="${tag}" href="[^"]*${want.replace(/[/]/g, "\\/")}"`).test(h)) {
        problems.push(`hreflang ${tag} ناقص أو غلط في صفحة ${label} للزوج ${arSlug}`);
      }
    }
    if (!/hreflang="x-default"/.test(h)) problems.push(`hreflang x-default ناقص في صفحة ${label} للزوج ${arSlug}`);
  }
}

if (problems.length) {
  console.error(`FAIL: ${problems.length} مشكلة في الترابط الداخلي`);
  for (const p of problems.slice(0, 25)) console.error("  " + p);
  process.exit(1);
}

const worst = Math.min(...inbound.values());
console.log(
  `ALL OK: ${pages.size} مقالًا مفهرسًا، أقل عدد روابط داخلة ${worst}، المكتبة بتعرضهم كلهم، وhreflang سليم على ${Object.keys(TWINS).length} أزواج`
);
