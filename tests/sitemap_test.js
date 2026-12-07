#!/usr/bin/env node
/* ============================================================
 * حاجز خريطة الموقع والأرقام المعلنة
 * ------------------------------------------------------------
 * العطل: كانت sitemap.xml تعلن 20,536 رابطًا منها 12,286 (61%) بلا صفحة
 * على القرص (قسم /articles يعلن 20,280 والموجود 7,994)، وكانت الصفحة
 * الرئيسية وllms.txt تَعِدان بـ«20,000 مقال». زحف محركات البحث إلى آلاف
 * صفحات 404 ناعمة، ووعدٌ لا يطابق المخزون.
 *
 * يقيس هذا الملف الواقع من القرص ويقارنه بالخريطة والنصوص المعلنة.
 *
 * التشغيل: node tests/sitemap_test.js   (ويُشغَّل تلقائيًا قبل npm test)
 * ============================================================ */
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const ROOT = path.join(__dirname, "..");
const PUBLIC = path.join(ROOT, "public");

let pass = 0;
const errs = [];
const ok = (m) => { pass++; console.log("OK   " + m); };
const fail = (m) => { errs.push(m); console.log("FAIL " + m); };
const chk = (n, c, x = "") => (c ? ok(n) : fail(n + (x ? " :: " + x : "")));

/* 1) الخريطة مطابقة للقرص (يبنيها السكربت بنفس القواعد) */
let buildOut = "";
try {
  buildOut = execFileSync(process.execPath, [path.join(ROOT, "scripts", "build_sitemap.js"), "--check"], { encoding: "utf8" });
} catch (e) {
  buildOut = String(e.stdout || e.message);
}
chk("sitemap.xml مطابقة للملفات على القرص", /OK\s+خريطة الموقع/.test(buildOut), buildOut.trim().split("\n")[0]);

/* 2) لا رابط ميت في الخريطة */
const xml = fs.readFileSync(path.join(PUBLIC, "sitemap.xml"), "utf8");
const urls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
const toFile = (u) => path.join(PUBLIC, decodeURIComponent(u.replace(/^https?:\/\/[^/]+/, "")).replace(/^\//, ""));
const dead = urls.filter((u) => {
  const f = toFile(u);
  return !(fs.statSync(f, { throwIfNoEntry: false })?.isFile() || fs.statSync(path.join(f, "index.html"), { throwIfNoEntry: false })?.isFile());
});
chk(`لا روابط ميتة في sitemap (${urls.length} رابطًا)`, dead.length === 0, dead.slice(0, 5).join(" · "));

/* 2b) بوابة الفهرسة: الخريطة = الصفحات الـindexable فقط
   خريطة فيها رابط noindex إشارة متناقضة، وصفحة indexable ناقصة خسارة فهرسة. */
const SKIPDIR = new Set(["node_modules", ".vercel", "img", "fonts", "data", "css", "js"]);
const htmlFiles = [];
(function walkDir(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) { if (!SKIPDIR.has(e.name)) walkDir(p); }
    else if (e.name.endsWith(".html")) htmlFiles.push(p);
  }
})(PUBLIC);
const urlOf = (f) => {
  const rel = path.relative(PUBLIC, f).split(path.sep).join("/");
  if (rel === "index.html") return "/";
  return "/" + (rel.endsWith("/index.html") ? rel.slice(0, -"index.html".length) : rel);
};
const headOf = (f) => fs.readFileSync(f, "utf8").slice(0, 4000);
const isNoindex = (h) => /name=["']robots["'][^>]*content=["'][^"']*noindex/i.test(h);
const indexablePages = htmlFiles.filter((f) => {
  const n = path.basename(f);
  if (n === "404.html" || /^google[0-9a-z]+\.html$/i.test(n)) return false;
  return !isNoindex(headOf(f));
});
const indexableSet = new Set(indexablePages.map(urlOf));
const smSet = new Set(urls.map((u) => decodeURIComponent(u.replace(/^https?:\/\/[^/]+/, ""))));
const noindexListed = [...smSet].filter((p) => {
  const f = path.join(PUBLIC, p.replace(/^\//, "") + "index.html");
  return fs.existsSync(f) && isNoindex(headOf(f));
});
const EXCL_FILE = path.join(ROOT, "content", "sitemap-exclude.json");
const EXCL = fs.existsSync(EXCL_FILE) ? JSON.parse(fs.readFileSync(EXCL_FILE, "utf8")) : [];
const exclSet = new Set(EXCL.map((e) => e.path));
const missingIndexable = [...indexableSet].filter((p) => !smSet.has(p) && !exclSet.has(p));
chk(`الخريطة = الصفحات الـindexable ناقص الاستثناءات الموثّقة (${smSet.size} رابطًا · ${indexableSet.size} indexable · ${exclSet.size} مستثناة · صفر noindex داخلها)`,
  noindexListed.length === 0 && missingIndexable.length === 0,
  "noindex داخل الخريطة: " + noindexListed.slice(0, 3).join(",") + " · ناقص: " + missingIndexable.slice(0, 3).join(","));
const exclBad = EXCL.filter((e) => {
  const f = path.join(PUBLIC, e.path.replace(/^\//, "") + "index.html");
  return !e.reason || !fs.existsSync(f) || isNoindex(headOf(f)) || smSet.has(e.path);
});
chk(`الاستثناءات موثّقة وسليمة (${EXCL.length} استثناء: موجودة، indexable، برة الخريطة، وسببها مكتوب)`,
  exclBad.length === 0, exclBad.slice(0, 3).map((e) => e.path).join(","));

/* 2c) قائمة الـnoindex المقصودة (صفحات أدوات/فهارس قصيرة) مطبّقة فعلًا */
const LIST_FILE = path.join(ROOT, "content", "noindex-paths.json");
const listedPaths = fs.existsSync(LIST_FILE) ? JSON.parse(fs.readFileSync(LIST_FILE, "utf8")) : [];
const listBad = listedPaths.filter((p) => {
  const f = path.join(PUBLIC, p.replace(/^\//, ""), "index.html");
  return !fs.existsSync(f) || !isNoindex(headOf(f)) || smSet.has(p);
});
chk(`قائمة الـnoindex القصيرة مطبّقة (${listedPaths.length} صفحة: noindex على القرص ومش في الخريطة)`,
  listBad.length === 0, listBad.slice(0, 3).join(","));

/* 3) كل مقال على القرص مُدرج */
const articleDirs = fs.readdirSync(path.join(PUBLIC, "articles"), { withFileTypes: true })
  .filter((e) => e.isDirectory() && fs.existsSync(path.join(PUBLIC, "articles", e.name, "index.html")))
  .map((e) => e.name);
const listed = new Set(urls.map((u) => decodeURIComponent(u.replace(/^https?:\/\/[^/]+/, "")).replace(/^\/|\/$/g, "")));
const listedArticles = articleDirs.filter((d) => listed.has(`articles/${d}`));
const KEEP_SET = new Set(JSON.parse(fs.readFileSync(path.join(PUBLIC, "keep-articles.json"), "utf8")));
const keepMissing = articleDirs.filter((d) => KEEP_SET.has(d) && !listed.has(`articles/${d}`));
const oldListed = listedArticles.filter((d) => !KEEP_SET.has(d));
chk(`كل مقال مفهرس مدرج، ومفيش مقال قديم في السايت ماب (${listedArticles.length} من ${articleDirs.length}؛ الباقي noindex)`,
  keepMissing.length === 0 && oldListed.length === 0,
  "ناقص: " + keepMissing.slice(0, 3).join(",") + " · قديم مدرج: " + oldListed.slice(0, 3).join(","));

/* 4) الأرقام المعلنة تطابق المخزون */
const homepage = fs.readFileSync(path.join(PUBLIC, "index.html"), "utf8");
const claims = [...homepage.matchAll(/([\d,]{4,})\s*(?:دليل|مقال)/g)].map((m) => Number(m[1].replace(/,/g, "")));
const inflated = claims.filter((n) => n > articleDirs.length);
chk("أرقام المقالات في الصفحة الرئيسية لا تتجاوز المخزون", inflated.length === 0, "معلن: " + inflated.join(", ") + ` · موجود: ${articleDirs.length}`);

const llms = fs.readFileSync(path.join(PUBLIC, "llms.txt"), "utf8");
const llmsClaims = [...llms.matchAll(/([\d,]{4,})\s*(?:مقال|دليل)/g)].map((m) => Number(m[1].replace(/,/g, "")));
const llmsInflated = llmsClaims.filter((n) => n > articleDirs.length);
chk("أرقام llms.txt لا تتجاوز المخزون", llmsInflated.length === 0, "معلن: " + llmsInflated.join(", "));

/* 5) لا يظهر رقم قديم متضخم في السكربتات */
const stale = ["public/index.html", "public/llms.txt", "public/llms-full.txt"]
  .filter((f) => /20,000|20,393/.test(fs.readFileSync(path.join(ROOT, f), "utf8")));
chk("لا أرقام متضخمة قديمة (20,000 / 20,393)", stale.length === 0, stale.join(", "));

console.log(errs.length ? `ERRORS ${errs.length}` : `ALL OK (${pass} checks)`);
if (errs.length) console.log(errs.map((e) => " - " + e).join("\n"));
process.exit(errs.length ? 1 : 0);
