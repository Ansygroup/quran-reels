#!/usr/bin/env node
/* build_keep_list.js — يبني public/keep-articles.json: المصدر الوحيد لقائمة المقالات المفهرسة.
   = كل slug في content/articles/ فقط (المقالات التحريرية).
   content/keep-base.json (الـ300 صفحة قوالب قديمة) مستبعَد بقصد: هي صفحات القوالب التي
   جاءت منها مشكلة أدسنس، وتبقى noindex,follow. لا تُعِد إضافتها.
   الوركر وbuild_sitemap وapply_noindex وbuild_posts بيقروا الملف الناتج — مفيش قائمة هارد-كود.
   التشغيل: node scripts/build_keep_list.js */
"use strict";
const fs = require("fs"), path = require("path");
const ROOT = path.join(__dirname, "..");
const CONTENT = path.join(ROOT, "content", "articles");
const OUT = path.join(ROOT, "public", "keep-articles.json");

const keep = [];
for (const f of fs.readdirSync(CONTENT).filter((f) => f.endsWith(".json")).sort()) {
  const slug = JSON.parse(fs.readFileSync(path.join(CONTENT, f), "utf8")).slug;
  if (slug && !keep.includes(slug)) keep.push(slug);
}
fs.writeFileSync(OUT, JSON.stringify(keep) + "\n");
console.log("keep-articles.json: " + keep.length + " editorial slug(s)");
