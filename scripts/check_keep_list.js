#!/usr/bin/env node
/* check_keep_list.js — حارس قائمة الفهرسة.
   يفشل لو أي مقال منشور في content/articles/ مش موجود في public/keep-articles.json،
   لأن apply_noindex وbuild_posts بيستخدموا الملف ده كمرجع وحيد: أي slug ناقص بيتحوّل noindex.
   التشغيل: node scripts/check_keep_list.js   (exit 0 = سليم، exit 1 = قائمة قديمة) */
"use strict";
const fs = require("fs"), path = require("path");
const ROOT = path.join(__dirname, "..");
const CONTENT = path.join(ROOT, "content", "articles");
const LIST = path.join(ROOT, "public", "keep-articles.json");

const published = fs.readdirSync(CONTENT).filter((f) => f.endsWith(".json"))
  .map((f) => JSON.parse(fs.readFileSync(path.join(CONTENT, f), "utf8")).slug)
  .filter(Boolean);
const keep = new Set(JSON.parse(fs.readFileSync(LIST, "utf8")));
const missing = published.filter((s) => !keep.has(s));

if (missing.length) {
  console.error("keep-articles.json ناقص " + missing.length + " مقال منشور — شغّل scripts/build_keep_list.js:");
  for (const m of missing) console.error("  - " + m);
  process.exit(1);
}
console.log("keep-list ok: " + published.length + " published article(s), " + keep.size + " in list");
