#!/usr/bin/env node
/* apply_noindex.js — يخرج كل مقالات القوالب من الفهرسة ويترك الـ٤٠ التحريرية فقط.
   يعدّل سطر الميتا فقط، ولا يلمس نص أي مقال.
   التشغيل: node scripts/apply_noindex.js [--check] */
"use strict";
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const PUBLIC = path.join(ROOT, "public");
const CONTENT = path.join(ROOT, "content", "articles");
const CHECK = process.argv.includes("--check");

/* مصدر واحد: نفس ملف public/keep-articles.json الذي يقراه الوركر وbuild_sitemap. */
/* حارس: لا يعمل السكربت لو قائمة الفهرسة أقدم من المقالات المنشورة — وإلا مقالات حيّة تتحوّل noindex. */
require("child_process").execFileSync(process.execPath, [path.join(__dirname, "check_keep_list.js")], { stdio: "inherit" });

const KEEP = new Set(JSON.parse(fs.readFileSync(path.join(PUBLIC, "keep-articles.json"), "utf8")));
const LIST = path.join(ROOT, "content", "noindex-paths.json");

const META_RE = /<meta\s+name="robots"[^>]*>/i;
const NOINDEX = '<meta name="robots" content="noindex, follow">';

function targets() {
  const out = new Set();
  const bases = [path.join(PUBLIC, "articles"), path.join(PUBLIC, "en", "articles")];
  for (const base of bases) {
    if (!fs.existsSync(base)) continue;
    for (const d of fs.readdirSync(base, { withFileTypes: true })) {
      if (!d.isDirectory()) continue;
      if (KEEP.has(d.name)) continue;
      const f = path.join(base, d.name, "index.html");
      if (fs.existsSync(f)) out.add(f);
    }
  }
  /* قرار ٧ ديسمبر: صفحات الأدوات والفهارس القصيرة (<٣٠٠ كلمة على اللايف) تفضل متاحة
     للزائر لكن مش معلنة كصفحة مهمة: noindex ومش في الخريطة.
     القائمة في content/noindex-paths.json — بيانات لا كود. */
  if (fs.existsSync(LIST)) {
    for (const p of JSON.parse(fs.readFileSync(LIST, "utf8"))) {
      const f = path.join(PUBLIC, p.replace(/^\//, ""), "index.html");
      if (fs.existsSync(f)) out.add(f);
    }
  }
  return [...out];
}

let changed = 0, already = 0, missing = 0;
for (const f of targets()) {
  const src = fs.readFileSync(f, "utf8");
  if (META_RE.test(src)) {
    const next = src.replace(META_RE, NOINDEX);
    if (next !== src) { if (!CHECK) fs.writeFileSync(f, next); changed++; }
    else already++;
  } else {
    const head = src.indexOf("</head>");
    if (head < 0) { missing++; continue; }
    if (!CHECK) fs.writeFileSync(f, src.slice(0, head) + NOINDEX + "\n" + src.slice(head));
    changed++;
  }
}
console.log((CHECK ? "[check] " : "") + "noindex: " + changed + " page(s) " + (CHECK ? "need change" : "updated") +
  " · " + already + " already noindex · " + missing + " without head · kept indexable: " + KEEP.size);
if (CHECK && changed) process.exit(1);
