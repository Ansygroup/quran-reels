#!/usr/bin/env node
/* ============================================================
 * باني sitemap-pages.xml — خريطة صفحات الموقع (بدون المقالات والمدونة).
 * ------------------------------------------------------------
 * السبب: كان الملف قائمة ثابتة تُحرَّر باليد، فلمّا اتشال الـnoindex عن
 * /ar/qibla-direction/ و/ar/quran-video-maker/ فضلوا بره الخريطة لأن حدًا
 * لم يتذكّر إضافتهم. القاعدة الآن: الملف يُبنى من المسارات على القرص،
 * فلا تحتاج صفحة جديدة أكثر من وجودها على القرص بلا noindex.
 *
 * القاعدة:
 *   • كل صفحة indexable تحت public/ ما عدا /articles/ و/en/articles/ و/blog/
 *   • تُحترم <lastmod> القديمة، والجديدة تأخذ تاريخ تعديل الملف
 *   • --check: يتحقق فقط ويخرج بـ1 عند أي انحراف (للبوابة)
 * ============================================================ */
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const PUBLIC = path.join(ROOT, "public");
const SITE = "https://quranreels.chatora.us.ci";
const MAP = path.join(PUBLIC, "sitemap-pages.xml");
const CHECK = process.argv.includes("--check");

const EXCLUDE_NAMES = new Set(["404.html"]);
const EXCLUDE_PREFIXES = ["/articles/", "/en/articles/", "/blog/", "/en/blog/", "/posts/"];
const isVerification = (f) => /^google[0-9a-z]+\.html$/i.test(f);

function walk(dir, acc = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (["node_modules", ".vercel", "img", "fonts", "data", "css", "js"].includes(e.name)) continue;
      walk(p, acc);
    } else if (e.name.endsWith(".html")) acc.push(p);
  }
  return acc;
}

function urlPathOf(file) {
  const rel = path.relative(PUBLIC, file).split(path.sep).join("/");
  if (rel === "index.html") return "/";
  if (rel.endsWith("/index.html")) return "/" + rel.slice(0, -"index.html".length);
  return "/" + rel;
}

function indexable(file) {
  const name = path.basename(file);
  if (EXCLUDE_NAMES.has(name) || isVerification(name)) return false;
  const head = fs.readFileSync(file, "utf8").slice(0, 4000);
  if (/name=["']robots["'][^>]*content=["'][^"']*noindex/i.test(head)) return false;
  return true;
}

function lastmodOf(file) {
  const d = fs.statSync(file).mtime;
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

const existing = new Map();
if (fs.existsSync(MAP)) {
  const xml = fs.readFileSync(MAP, "utf8");
  for (const m of xml.matchAll(/<url><loc>([^<]+)<\/loc>(?:<lastmod>([^<]+)<\/lastmod>)?/g)) {
    existing.set(decodeURIComponent(m[1].replace(/^https?:\/\/[^/]+/, "")), m[2] || "");
  }
}

const entries = [];
for (const file of walk(PUBLIC).sort()) {
  const url = urlPathOf(file);
  if (EXCLUDE_PREFIXES.some((p) => url.startsWith(p))) continue;
  if (!indexable(file)) continue;
  entries.push({ url, lastmod: existing.get(url) || lastmodOf(file) });
}
entries.sort((a, b) => (a.url === "/" ? -1 : b.url === "/" ? 1 : a.url.localeCompare(b.url)));

const xml =
  '<?xml version="1.0" encoding="UTF-8"?>\n' +
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
  entries
    .map((e) => `  <url><loc>${SITE}${e.url}</loc><lastmod>${e.lastmod}</lastmod><changefreq>weekly</changefreq></url>`)
    .join("\n") +
  "\n</urlset>\n";

const current = fs.existsSync(MAP) ? fs.readFileSync(MAP, "utf8") : "";
if (CHECK) {
  if (current !== xml) {
    console.error(`FAIL sitemap-pages.xml لا يطابق القرص (${entries.length} صفحة متوقعة)`);
    process.exit(1);
  }
  console.log(`OK   sitemap-pages.xml مطابق (${entries.length} صفحة)`);
  process.exit(0);
}
fs.writeFileSync(MAP, xml);
console.log(`sitemap-pages: ${entries.length} صفحة`);
